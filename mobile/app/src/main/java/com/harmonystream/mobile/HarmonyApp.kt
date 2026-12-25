package com.harmonystream.mobile

import android.app.Application
import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import com.harmonystream.mobile.data.AuthRepository
import com.harmonystream.mobile.data.AuthState
import com.harmonystream.mobile.data.Backend
import com.harmonystream.mobile.data.Catalog
import com.harmonystream.mobile.data.Library
import com.harmonystream.mobile.data.LibraryRepository
import com.harmonystream.mobile.offline.OfflineStore
import com.harmonystream.mobile.playback.AudioSources
import com.harmonystream.mobile.playback.PlayerConnection
import com.harmonystream.mobile.playback.StreamDataSource
import com.harmonystream.mobile.spotify.ImportService
import com.harmonystream.mobile.spotify.SpotifyImport
import com.harmonystream.mobile.yt.StreamResolver
import com.harmonystream.mobile.yt.YtDlp
import com.harmonystream.mobile.yt.YtDlpUpdater
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

@OptIn(UnstableApi::class)
/** Creates the app's few long-lived objects and starts Python before the first screen is drawn. */
class HarmonyApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val toasts = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val http: OkHttpClient = OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()

    lateinit var updater: YtDlpUpdater private set
    lateinit var yt: YtDlp private set
    lateinit var resolver: StreamResolver private set
    lateinit var offline: OfflineStore private set
    lateinit var audio: AudioSources private set
    lateinit var catalog: Catalog private set
    lateinit var auth: AuthRepository private set
    lateinit var library: Library private set
    lateinit var player: PlayerConnection private set
    lateinit var importer: SpotifyImport private set

    /** Set to open the import page, from a shared file or the notification. The page clears it. */
    val showImport = MutableStateFlow(false)

    /** Radio mode: the queue grows with related songs as it runs low. */
    @Volatile var radio = false

    override fun onCreate() {
        super.onCreate()
        updater = YtDlpUpdater(this, http)
        yt = YtDlp(this, updater::activePath)
        yt.start()
        resolver = StreamResolver(this, yt)
        val okhttp = OkHttpDataSource.Factory(http)
        offline = OfflineStore(this, scope, StreamDataSource.Factory(okhttp, resolver, urgent = false), ::toast)
        audio = AudioSources(this, http, StreamDataSource.Factory(okhttp, resolver), offline)
        catalog = Catalog(this, yt)
        thread(name = "audio-warmup") { audio.warmUp() }

        val supabase = Backend.client()
        auth = AuthRepository(this, supabase, scope)
        library = Library(scope, LibraryRepository(supabase, auth), ::toast)
        player = PlayerConnection(this)
        importer = SpotifyImport(this, scope, library, yt::match, ::toast) { ImportService.start(this) }

        scope.launch {
            auth.state.filter { it != AuthState.Loading }.map { auth.user?.id }.distinctUntilChanged().collect { id ->
                if (id != null) library.load() else library.reset()
                importer.setUser(id)
                if (id != null) auth.sync()
            }
        }
        scope.launch {
            delay(30_000) // well clear of the first songs of a session
            if (autoUpdate && updater.due()) updater.update(yt)
        }
    }

    private val prefs by lazy { getSharedPreferences("settings", Context.MODE_PRIVATE) }
    var autoUpdate: Boolean
        get() = prefs.getBoolean("autoUpdate", true)
        set(on) = prefs.edit().putBoolean("autoUpdate", on).apply()

    /** Seconds to blend one song into the next, 0 to 12; 0 is off. Same meaning and default as in the web app. */
    val crossfade by lazy { MutableStateFlow(prefs.getInt("crossfade", 0).coerceIn(0, 12)) }
    fun setCrossfade(seconds: Int) {
        crossfade.value = seconds
        prefs.edit().putInt("crossfade", seconds).apply()
    }

    /** Show the title banner when the song changes. */
    val banner by lazy { MutableStateFlow(prefs.getBoolean("banner", true)) }
    fun setBanner(on: Boolean) {
        banner.value = on
        prefs.edit().putBoolean("banner", on).apply()
    }

    fun toast(message: String) {
        toasts.tryEmit(message)
    }

    fun signOut() {
        player.stop()
        catalog.forget()
        scope.launch { auth.signOut() }
    }
}
