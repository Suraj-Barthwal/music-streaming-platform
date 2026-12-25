package com.harmonystream.mobile.spotify

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.harmonystream.mobile.HarmonyApp
import com.harmonystream.mobile.MainActivity
import com.harmonystream.mobile.R
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/** Keeps the app alive while an import runs, and shows how far it is. The work itself is in [SpotifyImport]. */
class ImportService : Service() {
    private var watching: Job? = null
    private var wake: PowerManager.WakeLock? = null
    private val app get() = application as HarmonyApp
    private val notes by lazy { getSystemService(NotificationManager::class.java) }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
            ServiceCompat.startForeground(this, RUNNING, note("Getting ready…", 0, 0), type)
        } catch (e: Exception) { // Android can refuse while the app is in the background; the import resumes when it is next opened
            Log.w("HarmonyImport", "no foreground service: ${e.javaClass.simpleName}")
            stopSelf()
            return START_NOT_STICKY
        }
        if (watching == null) {
            // The screen may be off for the whole import.
            wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "harmonystream:import").apply { acquire(6 * 3600_000L) }
            watching = app.scope.launch {
                var last = -1
                combine(app.importer.job, app.importer.waiting) { j, w -> j to w }.distinctUntilChanged().collect { (j, w) ->
                    if (j?.phase != Phase.RUNNING) {
                        if (j?.phase == Phase.DONE) finished(j)
                        stopSelf()
                    } else {
                        val total = j.total
                        val step = if (w != null) -2 else j.looked * 100 / maxOf(1, total)
                        if (step != last) { last = step; notes.notify(RUNNING, note(w ?: "${j.looked} of $total songs", j.looked, total)) }
                    }
                }
            }
        }
        return START_STICKY
    }

    /** Android allows this kind of service six hours a day. What is left waits until the app is opened again. */
    override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

    override fun onDestroy() {
        watching?.cancel()
        wake?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    private fun note(text: String, done: Int, total: Int): Notification = builder(this).setContentTitle("Importing from Spotify").setContentText(text)
        .setProgress(total, done, total == 0).setOngoing(true).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build()

    @SuppressLint("MissingPermission") // without permission Android simply does not show it
    private fun finished(j: ImportJob) = notes.notify(FINISHED, builder(this).setContentTitle("Spotify import finished").setContentText(SpotifyImport.summary(j)).setAutoCancel(true).build())

    companion object {
        private const val RUNNING = 71
        private const val FINISHED = 72
        const val OPEN = "com.harmonystream.mobile.OPEN_IMPORT"

        fun start(context: Context) {
            try {
                context.startForegroundService(Intent(context, ImportService::class.java))
            } catch (e: IllegalStateException) { // not allowed from the background; the import still runs while the app is alive
                Log.w("HarmonyImport", "import runs without its service")
            }
        }

        private fun builder(context: Context): NotificationCompat.Builder {
            context.getSystemService(NotificationManager::class.java)
                .createNotificationChannel(NotificationChannel("import", "Spotify import", NotificationManager.IMPORTANCE_LOW))
            val open = PendingIntent.getActivity(context, 7, Intent(context, MainActivity::class.java).setAction(OPEN), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            return NotificationCompat.Builder(context, "import").setSmallIcon(R.drawable.ic_import).setColor(0xFF2EE6A6.toInt()).setContentIntent(open).setOnlyAlertOnce(true)
        }
    }
}
