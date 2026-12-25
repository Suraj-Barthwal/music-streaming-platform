import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.chaquopy)
}

// Configuration lookup order: environment variable, then the project's .env file. Nothing is hard-coded in source.
val dotEnv = Properties().apply {
    val f = rootProject.file(".env")
    if (f.exists()) f.reader(Charsets.UTF_8).use { load(it) }
}
fun env(name: String): String = (System.getenv(name) ?: dotEnv.getProperty(name) ?: "").trim()
fun quoted(v: String) = "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val releaseStore = env("RELEASE_STORE_FILE")

android {
    namespace = "com.harmonystream.mobile"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.harmonystream.mobile"
        minSdk = 26
        targetSdk = 36
        versionCode = 5
        versionName = "1.3.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "SUPABASE_URL", quoted(env("SUPABASE_URL")))
        buildConfigField("String", "SUPABASE_ANON_KEY", quoted(env("SUPABASE_ANON_KEY")))

        // arm64-v8a: every current phone. x86_64: the emulator. Python 3.12+ has no 32-bit Android build.
        ndk { abiFilters += (env("ABIS").ifEmpty { "arm64-v8a,x86_64" }).split(",").map { it.trim() } }
    }

    signingConfigs {
        if (releaseStore.isNotEmpty()) create("release") {
            storeFile = rootProject.file(releaseStore)
            storePassword = env("RELEASE_STORE_PASSWORD")
            keyAlias = env("RELEASE_KEY_ALIAS")
            keyPassword = env("RELEASE_KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Without your own keystore the release build is signed with the debug key, so it can still be sideloaded.
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
        // For timing: runs at release speed, but unshrunk so the device tests can reach it.
        // gradlew connectedPerfAndroidTest -Pperf
        create("perf") {
            initWith(getByName("release"))
            isMinifyEnabled = false
            isShrinkResources = false
            matchingFallbacks += "release"
        }
    }
    if (project.hasProperty("perf")) testBuildType = "perf"
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

chaquopy {
    defaultConfig {
        version = "3.14"
        env("BUILD_PYTHON").takeIf { it.isNotEmpty() }?.let { buildPython(it) }
        pip {
            install("yt-dlp==2026.12.12")
            install("yt-dlp-ejs==0.9.0") // challenge-solver scripts; must be the version yt-dlp asks for
            install("requests") // gives yt-dlp keep-alive connections, which saves a TLS handshake per request
        }
        pyc { src = true; pip = true }
    }
}

dependencies {
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.lifecycle.compose)
    implementation(libs.androidx.navigation)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.session)
    implementation(libs.media3.okhttp)
    implementation(platform(libs.supabase.bom))
    implementation(libs.supabase.auth)
    implementation(libs.supabase.postgrest)
    implementation(libs.ktor.okhttp)
    implementation(libs.okhttp)
    implementation(libs.coil.compose)
    implementation(libs.coil.okhttp)
    implementation(libs.quickjs)
    implementation(libs.reorderable)
    implementation(libs.androidx.webkit)
    testImplementation(libs.junit)
    androidTestImplementation(libs.test.runner)
    androidTestImplementation(libs.test.ext)
}
