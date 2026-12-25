package com.harmonystream.mobile.data

import com.harmonystream.mobile.BuildConfig
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest

/** The Supabase project named in .env. Only the publishable key ships in the app; row level security guards the data. */
object Backend {
    val configured = BuildConfig.SUPABASE_URL.startsWith("https://") && BuildConfig.SUPABASE_ANON_KEY.isNotEmpty()

    fun client(): SupabaseClient = createSupabaseClient(
        supabaseUrl = if (configured) BuildConfig.SUPABASE_URL else "https://not-configured.invalid",
        supabaseKey = BuildConfig.SUPABASE_ANON_KEY.ifEmpty { "none" },
    ) {
        install(Auth) {
            // Music keeps playing in the background and still writes history, so keep the session fresh there too.
            enableLifecycleCallbacks = false
        }
        install(Postgrest)
    }
}
