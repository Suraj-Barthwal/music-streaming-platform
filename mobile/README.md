# HarmonyStream Mobile (Android)

HarmonyStream as a native Android app. Songs are found and streamed with **yt-dlp running on the phone**; accounts,
playlists, likes and history live in **Supabase**. No HarmonyStream server is involved.

> The desktop app uses the same Supabase project, so both show the same library and interests.

## 1. What is in the existing web app

| Part | What it is |
|---|---|
| `web/` | React 19, Vite, zustand stores, one audio element |
| `server/` | Fastify 5 music engine |
| Audio | `tools/ytworker.py` keeps yt-dlp loaded; the server relays the stream and also downloads the full song to a 1 GB cache |
| Supabase | Accounts, playlists, likes, history and interests |

Supabase tables, used as they are (this app needs no schema change):

| Table | Columns |
|---|---|
| `tracks` | `video_id, title, artist, duration, thumbnail` |
| `playlists` | `id, user_id, name, description, created_at, updated_at` |
| `playlist_tracks` | `playlist_id, video_id, position, added_at` |
| `likes` | `user_id, video_id, created_at` |
| `history` | `id, user_id, video_id, played_at` |

Sign-in is Supabase email and password, with email confirmation switched on in the project. After signing up, the app asks
for the code from the email, so the "Confirm signup" email template in Supabase must contain `{{ .Token }}`. There is no preferences table,
because the web app keeps preferences in the browser; this app keeps its own on the phone.

## 2. Architecture

Kotlin, Jetpack Compose, Media3 (ExoPlayer), supabase-kt, and Chaquopy for Python.

Chaquopy runs Python *inside* the app's process, so yt-dlp is loaded once at launch and stays loaded. The common
alternative, `youtubedl-android`, starts a new program for every request and pays the start-up cost on each tap.

| Web app | Here (`app/src/main/`) |
|---|---|
| `server/tools/ytworker.py` | `python/hs_ytdlp.py`, called through `yt/YtDlp.kt` |
| Stream address cache and relay | `yt/StreamResolver.kt`, `playback/StreamDataSource.kt` |
| Server audio cache | `playback/AudioSources.kt` (512 MB on the phone) |
| Search clean-up, shelves, radio rules | `core/MusicRules.kt`, `data/Catalog.kt` |
| Player store | `playback/PlaybackService.kt`, `playback/PlayerConnection.kt` |
| Library API and store | `data/LibraryRepository.kt`, `data/Library.kt` |
| `styles.css` colours and font | `ui/Theme.kt` |

What happens on a tap:

1. The screen shows the song as loading at once, and lookups for songs you skipped past are cancelled.
2. `StreamResolver` returns a cached address, or asks yt-dlp for one. Addresses last about six hours and survive restarts.
3. ExoPlayer streams from that address and starts after 250 ms of audio. Nothing is downloaded first.
4. Meanwhile the next two songs get their addresses, and the next one its first seconds of audio.

If YouTube refuses an address, the app gets a new one and carries on from the same byte.

**Crossfade** (Account > Playback, 0 to 12 s, off by default) works like the web app's: the ending song keeps playing on its
own player while the next one fades in on a second, which then takes over the queue (`playback/Crossfader.kt`). Skipping
cuts straight over. The title banner is `ui/TransitionBanner.kt`.

**First-time setup** (`ui/App.kt`): a new account goes Interests > Move from Spotify > Home, once. The step reached is saved in
the account's Supabase profile data (`user_metadata.setup`), so it follows the account to another phone. Accounts without
that value, meaning all older ones, skip the setup.

**Interests** (`ui/InterestsScreen.kt`, `core/Tastes.kt`) are saved the same way (`user_metadata.interests`). Each pick brings
related ones forward without moving earlier picks. Home shows up to six interest rows a day and rotates through the rest.

**Move from Spotify** (`spotify/`) uses [Exportify](https://exportify.app), a third-party service:

- `ConnectActivity.kt` and `ExportPage.kt` open it inside the app. Only Exportify and Spotify's login pages can load, the
  address is always shown, app code runs only on exportify.app, and cookies and page data are wiped on opening and closing.
- `ExportReader.kt` reads Exportify's ZIP or CSV, Spotify's own data download, and any CSV with title and artist columns.
- `Matcher.kt` picks the YouTube song by title, artist and length. `SpotifyImport.kt` runs the import, saves its progress and
  resumes it. `ImportService.kt` keeps it running and shows the notification.
- Imported playlists get the description "Imported from Spotify". A second import finds them by name and
  that description, so renaming one in the app means the next import creates it again.

The queue is not restored after Android closes the app.

## 3. Build and install

You need:

- JDK 17 or newer
- the Android SDK (Android Studio includes both). Gradle downloads platform 37.2 itself if it is missing.
- **Python 3.14** on the computer. Chaquopy uses it while building; the phone needs nothing.

Run everything from this folder, in PowerShell.

**Supabase keys.** Copy the example file:

```powershell
Copy-Item .env.example .env
```

Then set `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the publishable/anon key, never `service_role`). If `python` is not 3.14,
also set `BUILD_PYTHON`. Environment variables with the same names win over the file. If the SDK is not found, put
`sdk.dir=C:/Users/YOU/AppData/Local/Android/Sdk` in `local.properties`.

**Build.** Dependencies are downloaded by the first build.

```powershell
.\gradlew.bat assembleRelease
```

**Install** on a phone with USB debugging on, or on a running x86_64 emulator:

```powershell
adb install -r app\build\outputs\apk\release\app-release.apk
```

For development, `.\gradlew.bat installDebug` builds and installs in one step, but debug builds start songs more slowly.

The release APK is signed with your debug key unless you set the `RELEASE_*` values in `.env`. Set `ABIS=arm64-v8a` for a
smaller APK that runs on phones only. Phones need Android 8 or newer and a 64-bit processor.

## 4. Tests

```powershell
.\gradlew.bat testDebugUnitTest
```

```powershell
.\gradlew.bat connectedPerfAndroidTest -Pperf
```

The second runs 29 tests on a connected device against real YouTube at release speed, without a login; sign-in and imports use
a stand-in for Supabase. It **uninstalls the
app afterwards**, including its data. Timings are in `adb logcat -s HarmonyTest HarmonyPlay HarmonyYt`.

## 5. Keeping yt-dlp working

YouTube changes often, and an outdated yt-dlp is the usual reason songs stop playing. The app checks PyPI once a day,
verifies the download's SHA-256 checksum, and switches without a restart. If the new version does not load, it goes back to
the previous one. **Account > Music engine** shows the version and has a manual check and an off switch.

To change the version built into the APK, edit both `yt-dlp` lines in `app/build.gradle.kts`.

## 6. Latency

Measured on 25 December 2026 on an x86_64 emulator at release speed, on home broadband. A phone on mobile data will differ.

| Case | Tap to sound |
|---|---|
| Song never played, nothing cached (38 starts) | 1.1 to 3.0 s, typically 1.6 s; the slowest were first songs after launch |
| Next song in the queue, already prefetched | about 0.2 s |
| Replay, or a downloaded song | 0.2 to 0.4 s |
| Jump to a part not loaded yet | 0.3 to 0.8 s |
| YouTube refuses the address and a new one is needed | 2.1 to 2.5 s |
| Fallback that solves YouTube's JavaScript challenge | 11 s or more, rare |

Where the time goes for a new song:

- **0.7 to 0.8 s: yt-dlp asking YouTube for the address.** One request, plus some processor time.
- **0.3 to 0.9 s: connecting to the audio server** and receiving the first audio.
- **First song after launch: up to about 2 s more** if you tap before Python has loaded.

If starts go over 3 seconds, check in this order. **Account > Music engine** shows the last start time.

1. **`adb logcat -s HarmonyYt HarmonyPlay`**. "(full)" means the slow fallback is in use: update yt-dlp.
2. **"extracted in" over 1.5 s:** slow connection to YouTube, or a busy processor. On a fully loaded computer the emulator
   once took 45 s, so close other heavy work before measuring.
3. **Extraction is quick but sound is late:** the connection to the audio server. `setBufferDurationsMs` in
   `PlaybackService.kt` holds the start buffer; below 250 ms there is little to gain and stutter becomes likely.
4. **Prefetch more:** `Prefetcher.kt` prepares two songs ahead. More makes skipping faster but uses more data.
