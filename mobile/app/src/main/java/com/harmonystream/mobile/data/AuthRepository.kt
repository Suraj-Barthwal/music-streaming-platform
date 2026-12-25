package com.harmonystream.mobile.data

import android.content.Context
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.OtpType
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.exception.AuthErrorCode
import io.github.jan.supabase.auth.exception.AuthRestException
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.auth.status.SessionStatus
import io.github.jan.supabase.auth.user.UserInfo
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/** Where a new account is in its first-time setup. Accounts made before there was one have nothing saved, which means [DONE]. */
enum class Setup { INTERESTS, SPOTIFY, DONE }

data class User(val id: String, val email: String, val username: String, val interests: List<String> = emptyList(), val setup: Setup = Setup.DONE)

sealed interface AuthState {
    data object Loading : AuthState
    data object SignedOut : AuthState
    data class SignedIn(val user: User) : AuthState
}

sealed interface AuthResult {
    data object Ok : AuthResult
    /** The account exists but its email address still has to be confirmed with the code Supabase sent. */
    data object ConfirmEmail : AuthResult
    data class Error(val message: String) : AuthResult
}

class AuthRepository(context: Context, private val supabase: SupabaseClient, scope: CoroutineScope) {
    private val prefs = context.getSharedPreferences("profile", Context.MODE_PRIVATE)

    /** Changes that Supabase may not have yet, per account. They count at once and are sent when there is a connection. */
    private val local = context.getSharedPreferences("account-changes", Context.MODE_PRIVATE)
    private val changed = MutableStateFlow(0)

    val state: StateFlow<AuthState> = combine(supabase.auth.sessionStatus, changed) { s, _ ->
        when (s) {
            is SessionStatus.Initializing -> AuthState.Loading
            is SessionStatus.Authenticated -> s.session.user?.let { AuthState.SignedIn(it.toUser().also(::remember).withChanges()) } ?: remembered()
            is SessionStatus.NotAuthenticated -> AuthState.SignedOut
            // Opened without internet: the session could not be renewed yet. Stay signed in so downloads still play.
            is SessionStatus.RefreshFailure -> remembered()
        }
    }.stateIn(scope, SharingStarted.Eagerly, AuthState.Loading)

    val user: User? get() = (state.value as? AuthState.SignedIn)?.user

    private fun UserInfo.toUser() = User(
        id = id,
        email = email.orEmpty(),
        username = userMetadata?.get("username")?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: email.orEmpty().substringBefore('@'),
        interests = (userMetadata?.get("interests") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty(),
        setup = setup((userMetadata?.get("setup") as? JsonPrimitive)?.contentOrNull),
    )

    private fun setup(name: String?) = Setup.entries.firstOrNull { it.name.equals(name, true) } ?: Setup.DONE

    private fun User.withChanges() = copy(
        interests = local.getString("interests:$id", null)?.split(',')?.filter { it.isNotEmpty() } ?: interests,
        setup = local.getString("setup:$id", null)?.let { maxOf(setup(it), setup) } ?: setup,
    )

    private fun remember(u: User) = prefs.edit().putString("id", u.id).putString("email", u.email).putString("username", u.username).putString("interests", u.interests.joinToString(",")).putString("setup", u.setup.name).apply()

    private fun remembered(): AuthState {
        val id = prefs.getString("id", null) ?: return AuthState.SignedOut
        return AuthState.SignedIn(User(id, prefs.getString("email", "").orEmpty(), prefs.getString("username", "").orEmpty(), prefs.getString("interests", "").orEmpty().split(',').filter { it.isNotEmpty() }, setup(prefs.getString("setup", null))).withChanges())
    }

    suspend fun signIn(email: String, password: String): AuthResult = attempt {
        supabase.auth.signInWith(Email) {
            this.email = email.trim()
            this.password = password
        }
        AuthResult.Ok
    }

    suspend fun signUp(email: String, username: String, password: String): AuthResult = attempt {
        val created = supabase.auth.signUpWith(Email) {
            this.email = email.trim()
            this.password = password
            data = buildJsonObject { put("username", username.trim()); put("setup", Setup.INTERESTS.name.lowercase()) }
        }
        when {
            supabase.auth.currentSessionOrNull() != null -> AuthResult.Ok
            created?.identities?.isEmpty() == true -> AuthResult.Error("Email already registered")
            else -> AuthResult.ConfirmEmail
        }
    }

    /** Finishes signing up with the code from the email, which also logs in. */
    suspend fun confirmEmail(email: String, code: String): AuthResult = attempt {
        supabase.auth.verifyEmailOtp(OtpType.Email.SIGNUP, email.trim(), code)
        if (supabase.auth.currentSessionOrNull() != null) AuthResult.Ok else AuthResult.Error("Your email is confirmed. Go back and log in.")
    }

    suspend fun resendCode(email: String): AuthResult = attempt {
        supabase.auth.resendEmail(OtpType.Email.SIGNUP, email.trim())
        AuthResult.Ok
    }

    /**
     * Saves picks, the setup step, or both. Kept in the account's own profile data in Supabase, next to the username, so no
     * table is needed. Takes effect at once; false means it is only on this phone so far, and goes to the account later.
     */
    suspend fun save(interests: List<String>? = null, setup: Setup? = null): Boolean {
        val id = user?.id ?: return false
        local.edit().apply {
            if (interests != null) putString("interests:$id", interests.joinToString(",")).remove("draft:$id")
            if (setup != null) putString("setup:$id", setup.name)
        }.apply()
        changed.value++
        return sync()
    }

    private val syncing = Mutex()

    suspend fun sync(): Boolean = syncing.withLock {
        val id = user?.id ?: return false
        val interests = local.getString("interests:$id", null)
        val step = local.getString("setup:$id", null)
        val saved = supabase.auth.currentUserOrNull()?.takeIf { it.id == id }?.toUser() ?: return false
        val newStep = step?.takeIf { setup(it) > saved.setup }
        if (interests == null && newStep == null) return true
        val result = attempt {
            supabase.auth.updateUser {
                data {
                    if (interests != null) put("interests", JsonArray(interests.split(',').filter { it.isNotEmpty() }.map(::JsonPrimitive)))
                    if (newStep != null) put("setup", newStep.lowercase())
                }
            }
            AuthResult.Ok
        }
        // Unless the picks changed again while this was on its way.
        if (result == AuthResult.Ok && interests != null && local.getString("interests:$id", null) == interests) local.edit().remove("interests:$id").apply()
        result == AuthResult.Ok
    }

    /** Picks that were not saved yet, so closing the app halfway through the setup does not lose them. */
    var draft: List<String>?
        get() = user?.let { local.getString("draft:${it.id}", null) }?.split(',')?.filter { it.isNotEmpty() }
        set(ids) { user?.let { u -> local.edit().apply { if (ids == null) remove("draft:${u.id}") else putString("draft:${u.id}", ids.joinToString(",")) }.apply() } }

    private suspend fun attempt(block: suspend () -> AuthResult): AuthResult = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: AuthRestException) {
        when (e.errorCode) {
            AuthErrorCode.EmailNotConfirmed -> AuthResult.ConfirmEmail
            AuthErrorCode.OtpExpired -> AuthResult.Error("That code is wrong or has expired. Check it, or send a new one.")
            AuthErrorCode.OverEmailSendRateLimit -> AuthResult.Error("Too many emails were sent. Wait a while, then try again.")
            else -> AuthResult.Error(e.errorDescription)
        }
    } catch (e: Exception) {
        AuthResult.Error("Couldn't reach the server. Check your connection and try again.")
    }

    suspend fun signOut() {
        prefs.edit().clear().apply()
        // Offline the server can't be told, but this phone must still forget the session.
        runCatching { supabase.auth.signOut() }.onFailure { supabase.auth.clearSession() }
    }
}
