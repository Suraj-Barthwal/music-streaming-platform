package com.harmonystream.mobile

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.content.IntentCompat
import com.harmonystream.mobile.spotify.ImportService
import com.harmonystream.mobile.ui.App
import com.harmonystream.mobile.ui.HarmonyTheme

class MainActivity : ComponentActivity() {
    private val app get() = application as HarmonyApp

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(0), SystemBarStyle.dark(0))
        super.onCreate(savedInstanceState)
        app.player.connect()
        if (savedInstanceState == null) handle(intent)
        setContent { HarmonyTheme { App(app) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /** A file shared to the app, or a tap on the import's notification. */
    private fun handle(intent: Intent) {
        // Reopened from the recent apps list, Android repeats the old intent.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        when (intent.action) {
            Intent.ACTION_SEND -> {
                val file = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) ?: return
                app.importer.open(file)
                app.showImport.value = true
            }
            ImportService.OPEN -> app.showImport.value = true
        }
    }
}
