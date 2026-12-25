package com.harmonystream.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp

@Composable
fun Field(
    label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, hint: String? = null,
    keyboard: KeyboardType = KeyboardType.Text, ime: ImeAction = ImeAction.Next, fill: ContentType? = null, onDone: () -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    val secret = keyboard == KeyboardType.Password
    Column(modifier) {
        Text(label, style = Type.strong)
        BasicTextField(
            value, onChange,
            Modifier.fillMaxWidth().padding(top = 6.dp).onFocusChanged { focused = it.isFocused }
                .semantics { contentDescription = label; if (fill != null) contentType = fill },
            textStyle = Type.body, singleLine = true, cursorBrush = SolidColor(Hs.accent),
            visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = keyboard, imeAction = ime, autoCorrectEnabled = false),
            keyboardActions = if (ime == ImeAction.Next) KeyboardActions.Default else KeyboardActions { onDone() },
        ) { inner ->
            Box(Modifier.background(Hs.bg, RoundedCornerShape(8.dp)).border(1.dp, if (focused) Hs.text else Hs.line, RoundedCornerShape(8.dp)).padding(14.dp)) { inner() }
        }
        if (hint != null) Text(hint, Modifier.padding(top = 4.dp), style = Type.sub)
    }
}

@Composable
fun NameDialog(title: String, initial: String, action: String, onClose: () -> Unit, onDone: (String) -> Unit) {
    var name by remember { mutableStateOf(initial) }
    val focus = remember { FocusRequester() }
    val submit = { if (name.isNotBlank()) onDone(name.trim()) }
    LaunchedEffect(Unit) { focus.requestFocus() }
    AlertDialog(
        onClose, containerColor = Hs.elev,
        title = { Text(title, style = Type.h2) },
        text = { Field("Playlist name", name, { name = it.take(100) }, Modifier.focusRequester(focus), ime = ImeAction.Done, onDone = submit) },
        confirmButton = { TextButton(submit, enabled = name.isNotBlank()) { Text(action, style = Type.strong, color = Hs.accent) } },
        dismissButton = { TextButton(onClose) { Text("Cancel", style = Type.strong, color = Hs.muted) } },
    )
}

@Composable
fun ConfirmDialog(title: String, body: String, action: String, onClose: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onClose, containerColor = Hs.elev,
    title = { Text(title, style = Type.h2) },
    text = { Text(body, style = Type.body, color = Hs.muted) },
    confirmButton = { TextButton({ onConfirm(); onClose() }) { Text(action, style = Type.strong, color = Hs.danger) } },
    dismissButton = { TextButton(onClose) { Text("Cancel", style = Type.strong, color = Hs.muted) } },
)
