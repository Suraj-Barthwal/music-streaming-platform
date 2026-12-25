package com.harmonystream.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.harmonystream.mobile.data.AuthResult
import com.harmonystream.mobile.data.Backend
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun AuthScreen() {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var register by rememberSaveable { mutableStateOf(false) }
    var email by rememberSaveable { mutableStateOf("") }
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var confirming by rememberSaveable { mutableStateOf(false) } // survives leaving the app to read the email
    var newCode by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    val submit: () -> Unit = submit@{
        if (busy) return@submit
        error = when {
            '@' !in email -> "Enter your email address"
            register && username.trim().length < 2 -> "Username needs at least 2 characters"
            password.length < 8 && register -> "Password needs at least 8 characters"
            password.isEmpty() -> "Enter your password"
            else -> null
        }
        if (error != null) return@submit
        busy = true
        scope.launch {
            when (val r = if (register) app.auth.signUp(email, username, password) else app.auth.signIn(email, password)) {
                AuthResult.Ok -> Unit
                AuthResult.ConfirmEmail -> { newCode = register; confirming = true; register = false; password = "" }
                is AuthResult.Error -> error = r.message
            }
            busy = false
        }
    }

    Column(
        Modifier.fillMaxSize().background(Brush.radialGradient(listOf(Color(0xFF12362B), Hs.bg), Offset(540f, 0f), 1500f))
            .verticalScroll(rememberScrollState()).systemBarsPadding().imePadding().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(32.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Logo, null, Modifier.size(34.dp), Hs.accent)
            Text("HarmonyStream", Modifier.padding(start = 10.dp), style = Type.h2.copy(fontSize = 24.sp))
        }
        Text(if (confirming) "Check your email" else "Search a song. Press play.", Modifier.padding(top = 24.dp), style = Type.h1, textAlign = TextAlign.Center)
        Column(
            Modifier.padding(top = 28.dp).widthIn(max = 420.dp).fillMaxWidth().background(Hs.panel, RoundedCornerShape(16.dp)).padding(24.dp),
            Arrangement.spacedBy(16.dp),
        ) {
            if (!Backend.configured) {
                Text("Supabase isn't set up. Add SUPABASE_URL and SUPABASE_ANON_KEY to the project's .env file and build again.", style = Type.strong, color = Hs.danger)
            }
            if (confirming) return@Column ConfirmEmail(email.trim(), newCode) { confirming = false; error = null }
            Field("Email", email, { email = it }, keyboard = KeyboardType.Email, fill = ContentType.EmailAddress)
            if (register) Field("Username", username, { username = it.take(40) }, fill = ContentType.NewUsername)
            Field(
                "Password", password, { password = it }, hint = if (register) "At least 8 characters" else null, keyboard = KeyboardType.Password,
                ime = ImeAction.Go, fill = if (register) ContentType.NewPassword else ContentType.Password, onDone = submit,
            )
            error?.let { Text(it, style = Type.strong, color = Hs.danger) }
            PillButton(if (busy) "Please wait…" else if (register) "Create account" else "Log in", Modifier.fillMaxWidth(), !busy && Backend.configured, onClick = submit)
            Text(
                if (register) "Already have an account? Log in" else "New here? Create an account",
                Modifier.align(Alignment.CenterHorizontally).clickable { register = !register; error = null }.padding(12.dp),
                style = Type.strong, color = Hs.muted,
            )
        }
    }
}

/** Second step of signing up: type in the code Supabase sent. [justSent] is false when arriving here from a failed login. */
@Composable
internal fun ColumnScope.ConfirmEmail(email: String, justSent: Boolean, onBack: () -> Unit) {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    var code by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var wait by remember { mutableIntStateOf(if (justSent) 60 else 0) } // Supabase allows one email a minute
    LaunchedEffect(wait) { if (wait > 0) { delay(1_000); wait-- } }

    fun run(block: suspend () -> AuthResult, then: () -> Unit) {
        if (busy) return
        busy = true
        error = null
        notice = null
        scope.launch {
            when (val r = block()) {
                is AuthResult.Error -> error = r.message
                else -> then()
            }
            busy = false
        }
    }
    val confirm = { if (code.length < 6) error = "Enter the whole code from the email" else run({ app.auth.confirmEmail(email, code) }) {} }

    BackHandler(onBack = onBack)
    Text(
        if (justSent) "We sent a code to $email. Enter it here to finish creating your account." else "$email isn't confirmed yet. Enter the code from your sign-up email, or send a new one.",
        style = Type.body,
    )
    Field("Code", code, { t -> code = t.filter { it in '0'..'9' }.take(10) }, hint = "Can't find it? Look in your spam folder.", keyboard = KeyboardType.Number, ime = ImeAction.Go, onDone = confirm)
    notice?.let { Text(it, style = Type.strong, color = Hs.accent) }
    error?.let { Text(it, style = Type.strong, color = Hs.danger) }
    PillButton(if (busy) "Please wait…" else "Confirm", Modifier.fillMaxWidth(), !busy, onClick = confirm)
    PillButton(if (wait > 0) "Send a new code in $wait s" else "Send a new code", Modifier.fillMaxWidth(), !busy && wait == 0, quiet = true) {
        run({ app.auth.resendCode(email) }) { notice = "Sent. Use the newest code."; wait = 60 }
    }
    Text("Back to log in", Modifier.align(Alignment.CenterHorizontally).clickable(onClick = onBack).padding(12.dp), style = Type.strong, color = Hs.muted)
}
