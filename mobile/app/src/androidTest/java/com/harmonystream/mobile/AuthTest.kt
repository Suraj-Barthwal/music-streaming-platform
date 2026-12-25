package com.harmonystream.mobile

import android.content.Context
import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.harmonystream.mobile.data.AuthRepository
import com.harmonystream.mobile.data.AuthResult
import com.harmonystream.mobile.data.AuthState
import com.harmonystream.mobile.data.Setup
import com.harmonystream.mobile.data.User
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.MemorySessionManager
import io.github.jan.supabase.createSupabaseClient
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Signing up, against a stand-in for Supabase that answers as the real one does. Sends nothing and creates no account. */
@RunWith(AndroidJUnit4::class)
class AuthTest {
    private val requests = mutableListOf<String>()
    private var profile = """{"username":"Asha"}"""
    private var offline = false
    private val user get() = """{"id":"u1","aud":"authenticated","email":"a@b.co","user_metadata":$profile,
        "identities":[{"id":"u1","identity_id":"i1","user_id":"u1","provider":"email","identity_data":{},"created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z","last_sign_in_at":"2026-01-01T00:00:00Z"}]}"""

    private fun answer(path: String, body: String): Pair<Int, String> = when {
        path.endsWith("/signup") -> { if ("\"setup\":\"interests\"" in body) profile = """{"username":"Asha","setup":"interests"}"""; 200 to user }
        path.endsWith("/token") -> 400 to """{"code":400,"error_code":"email_not_confirmed","msg":"Email not confirmed"}"""
        path.endsWith("/verify") && "123456" in body -> 200 to """{"access_token":"a.b.c","refresh_token":"r","token_type":"bearer","expires_in":3600,"user":$user}"""
        path.endsWith("/verify") -> 403 to """{"code":403,"error_code":"otp_expired","msg":"Token has expired or is invalid"}"""
        path.endsWith("/user") -> { profile = merged(profile, body); 200 to user }
        else -> 200 to "{}"
    }

    /** Supabase adds the sent fields to the profile and keeps the others. */
    private fun merged(old: String, body: String): String {
        val o = org.json.JSONObject(old)
        val sent = org.json.JSONObject(body).getJSONObject("data")
        sent.keys().forEach { o.put(it, sent.get(it)) }
        return o.toString()
    }

    private val scope = CoroutineScope(Dispatchers.Default)
    private val client = createSupabaseClient("https://stand-in.invalid", "key") {
        httpEngine = OkHttp.create {
            addInterceptor { chain ->
                if (offline) throw java.io.IOException("offline")
                val r = chain.request()
                val body = Buffer().also { r.body?.writeTo(it) }.readUtf8()
                synchronized(requests) { requests += "${r.method} ${r.url.encodedPath} $body" }
                val (status, json) = answer(r.url.encodedPath, body)
                Response.Builder().request(r).protocol(Protocol.HTTP_1_1).code(status).message("x").body(json.toResponseBody("application/json".toMediaType())).build()
            }
        }
        install(Auth) { sessionManager = MemorySessionManager(); enableLifecycleCallbacks = false }
    }
    private val context = object : ContextWrapper(InstrumentationRegistry.getInstrumentation().targetContext) {
        override fun getSharedPreferences(name: String, mode: Int) = super.getSharedPreferences("test-$name", Context.MODE_PRIVATE)
    }
    init { for (p in listOf("profile", "account-changes")) context.getSharedPreferences(p, Context.MODE_PRIVATE).edit().clear().commit() }
    private val auth = AuthRepository(context, client, scope)
    private fun until(check: (User) -> Boolean) = runBlocking { withTimeout(5_000) { (auth.state.first { it is AuthState.SignedIn && check(it.user) } as AuthState.SignedIn).user } }

    @After fun close() = scope.cancel()

    @Test fun signUpAsksForTheCodeAndTheCodeLogsIn() = runBlocking {
        assertEquals(AuthResult.ConfirmEmail, auth.signUp("a@b.co", "Asha", "password1"))
        val wrong = auth.confirmEmail("a@b.co", "999999")
        assertTrue("$wrong", wrong is AuthResult.Error && "wrong or has expired" in wrong.message)
        assertEquals(AuthResult.Ok, auth.confirmEmail("a@b.co", "123456"))
        val state = withTimeout(5_000) { auth.state.first { it is AuthState.SignedIn } } as AuthState.SignedIn
        assertEquals("Asha", state.user.username)

        assertEquals("a new account starts with the setup", Setup.INTERESTS, state.user.setup)
    }

    @Test fun setupMovesOnOnceAndFollowsTheAccount() = runBlocking {
        auth.signUp("a@b.co", "Asha", "password1")
        auth.confirmEmail("a@b.co", "123456")
        until { it.setup == Setup.INTERESTS }
        auth.draft = listOf("punjabi")
        assertEquals("picks survive closing the app halfway", listOf("punjabi"), AuthRepository(context, client, scope).let { again -> withTimeout(5_000) { again.state.first { it is AuthState.SignedIn } }; again.draft })
        assertTrue(auth.save(listOf("punjabi", "rock"), Setup.SPOTIFY))
        assertEquals(listOf("punjabi", "rock"), until { it.setup == Setup.SPOTIFY }.interests)
        assertEquals(null, auth.draft)
        assertTrue("saved in the account: $profile", "\"setup\":\"spotify\"" in profile && "rock" in profile && "Asha" in profile)

        // Skipping without a connection must neither block nor be forgotten.
        offline = true
        assertTrue(!auth.save(setup = Setup.DONE))
        assertEquals(listOf("punjabi", "rock"), until { it.setup == Setup.DONE }.interests)
        val restarted = AuthRepository(context, client, scope)
        withTimeout(5_000) { restarted.state.first { (it as? AuthState.SignedIn)?.user?.setup == Setup.DONE } }
        offline = false
        assertTrue(restarted.sync())
        assertTrue("another phone sees it too: $profile", "\"setup\":\"done\"" in profile)
    }

    @Test fun existingAccountsAreNotAskedAgain() = runBlocking {
        auth.confirmEmail("a@b.co", "123456") // this profile was made before the setup existed
        assertEquals(Setup.DONE, until { true }.setup)
    }

    @Test fun loggingInUnconfirmedAsksForTheCode() = runBlocking {
        assertEquals(AuthResult.ConfirmEmail, auth.signIn("a@b.co", "password1"))
        assertEquals(AuthResult.Ok, auth.resendCode("a@b.co"))
        assertTrue(requests.toString(), requests.any { "/resend" in it && "signup" in it && "a@b.co" in it })
    }
}
