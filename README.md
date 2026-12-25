# HarmonyStream

A personal music streaming app with a Spotify-style interface, for Windows, Android and Mac. Your playlists, likes and interests follow your account.

![React](https://img.shields.io/badge/React-TypeScript-61dafb?logo=react&logoColor=white)
![Fastify](https://img.shields.io/badge/Server-Fastify-000000?logo=fastify&logoColor=white)
![Electron](https://img.shields.io/badge/Desktop-Electron-47848f?logo=electron&logoColor=white)
![Android](https://img.shields.io/badge/Android-Kotlin%20%2B%20Compose-3ddc84?logo=android&logoColor=white)
![Supabase](https://img.shields.io/badge/Accounts-Supabase-3ecf8e?logo=supabase&logoColor=white)

**[Download for Windows](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/download/v4.0.0/HarmonyStream-Setup-2.0.0.exe)** | **[Download for Android](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/download/v4.0.0/HarmonyStream-Android-1.3.0.apk)** | **[Download for Mac (Apple Silicon)](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/download/v4.0.0/HarmonyStream-1.0.0-arm64.dmg)**

| Platform | App version | Needs |
|---|---|---|
| Windows | 2.0.0, new in v4 | 64-bit Windows |
| Android | 1.3.0, new in v4 | Android 8 or newer, 64-bit processor |
| Mac | 1.0.0, unchanged from v3 | Apple Silicon (M1 or newer) |

## What's new in v4

- **A native Android app.** It finds and streams songs on the phone itself, with no server.
- **Faster songs on Windows.** In our tests, a new song started in about 1 to 2 seconds, down from 13 to 20 in v3.
- **Interests.** Pick languages, genres, artists and moods, get related suggestions, and Home follows your taste.
- **Move from Spotify.** Bring your playlists and Liked Songs with you.
- **One account.** Playlists, likes, history and interests are shared between Windows and Android.
- **Music engine updates.** yt-dlp updates itself, checks each download, and goes back if a new version doesn't work.

The Mac app is the same one as in v3, so it doesn't have these changes yet.

**Jump to:** [Windows SmartScreen warning](#windows-protected-your-pc-smartscreen) | [Windows Smart App Control](#smart-app-control-blocked-an-app-that-may-be-unsafe) | [Install on Android](#installing-on-android) | [Install on Mac](#installing-on-mac) | [Verify your download](#check-that-your-download-is-genuine)

> **Windows shows a warning when I install it.** The installer isn't code-signed yet, so Windows warns about it. This is expected. Follow the steps below for whichever message you see.

### "Windows protected your PC" (SmartScreen)

Click **More info**, then **Run anyway**.

<img width="536" height="500" alt="image" src="https://github.com/user-attachments/assets/b1203e3f-4a45-49a9-a512-bbb8e97eb980" />

### "Smart App Control blocked an app that may be unsafe"

Smart App Control has no "run anyway" button, so you have to turn it off to install an unsigned app.

1. Open **Windows Security**, go to **App & browser control**, and click **Smart App Control settings**.

<img width="1917" height="1021" alt="image" src="https://github.com/user-attachments/assets/f4443c25-cf38-49ad-b199-5e727016aae9" />

<img width="1917" height="1022" alt="image" src="https://github.com/user-attachments/assets/53d1edb6-b3f3-487d-82fc-1b3f239b39a2" />


2. Select **Off** and confirm.

<img width="1917" height="1018" alt="image" src="https://github.com/user-attachments/assets/56010b36-01fc-45da-84e5-7e335f652b62" />

3. Run the installer again.

Turning Smart App Control off lowers protection for the whole PC. Recent Windows 11 updates let you switch it back on later from the same page, if the option is available on your PC. Only do this on a PC you control, and only for files from this repo's Releases page.

If Windows shows "Part of this app has been blocked" after installing, the same fix applies: turn Smart App Control off and start HarmonyStream again.

### Check that your download is genuine

Each release lists the SHA-256 checksum of every file. To compare it with your download, run this in PowerShell in the folder with the installer:

```
Get-FileHash .\HarmonyStream-Setup-2.0.0.exe -Algorithm SHA256
```

## Installing on Android

1. Download `HarmonyStream-Android-1.3.0.apk` from the [latest release](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/latest) on your phone.
2. Open the file. Android asks you to allow installs from your browser or file manager: allow it for that app.
3. Tap **Install**. If Play Protect warns that it doesn't know the app, choose to install anyway. The app isn't on the Play Store.

Only do this for files from this repo's Releases page.

## Installing on Mac

The Mac app in v4 is the v3 build, version 1.0.0, without the new v4 features.

The Mac installer is for Apple Silicon Macs (M1 or newer, 2020 and later). Intel Macs are not supported.

The app isn't signed with a paid Apple account, so macOS blocks it the first time you open it. This is expected.

1. Download `HarmonyStream-1.0.0-arm64.dmg` from the [latest release](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/latest).
2. Open the .dmg and drag HarmonyStream into Applications.
3. Open it from Applications. macOS will say it can't be opened.

<img width="229" height="246" alt="WhatsApp Image 2026-12-18 at 1 07 42 PM" src="https://github.com/user-attachments/assets/37afc0a4-25c1-4b7a-affe-7621115113a0" />

4. Click Done.

5. Go to **System Settings > Privacy & Security**, scroll down, find HarmonyStream, and click **Open Anyway** next to HarmonyStream.

<img width="627" height="740" alt="WhatsApp Image 2026-12-18 at 1 21 15 PM" src="https://github.com/user-attachments/assets/d2279947-8e08-42e0-96b1-4f6ad62069e2" />

6. Enter your admin password. After this it opens normally.

If macOS says the app is "damaged", run this in Terminal, then open the app again:

```
xattr -cr /Applications/HarmonyStream.app
```

Only do this for files from this repo's Releases page.

## Screenshots

These show the desktop app.

### Default theme
<img width="1917" height="1020" alt="image" src="https://github.com/user-attachments/assets/8cfeb69f-1a79-479b-903d-c8acd4dadbd9" />

Dark and green, with a floating glass player bar.

### Graphite theme
<img width="1917" height="1018" alt="image" src="https://github.com/user-attachments/assets/9d4875c8-5c0c-47fa-be24-29e2e9cb8837" />

A calmer grey-blue take on the same layout.

### Grunge theme
<img width="1917" height="1017" alt="image" src="https://github.com/user-attachments/assets/b828450b-690e-40db-bf07-3ea34d8491e7" />

Square corners, rough borders and a turntable on the right.

### The turntable
<img width="375" height="967" alt="image" src="https://github.com/user-attachments/assets/255cccc8-b4c2-487a-bbb8-53a78e770b36" />

The vinyl spins while a song plays, and the tonearm drops onto the record and creeps inward as the song progresses.

### Search, playlists and offline
<img width="1917" height="1020" alt="image" src="https://github.com/user-attachments/assets/919ddfa5-a0cc-4315-8179-b6a8555e5e77" />

<img width="1917" height="1015" alt="image" src="https://github.com/user-attachments/assets/e24ee9c1-d4de-4068-9c47-5c99cdf821d2" />

<img width="1916" height="1018" alt="image" src="https://github.com/user-attachments/assets/6fd90e53-4f20-4da4-abf8-92cee8cae1c6" />


### Theme picker
<img width="1002" height="320" alt="image" src="https://github.com/user-attachments/assets/2c749369-3f9f-4788-9206-1bef01a44de5" />


## Features

- **Search and play:** find songs and artists and start playing within seconds. A new song usually starts within 2 seconds on Windows and 3 on Android.
- **Home page:** a time-based greeting, quick tiles, "Jump back in" from your history and "Made for you" built from your likes and listening.
- **Playlists and likes:** create playlists, add songs from any list, and keep a Liked Songs collection. Playlist covers come from the first song.
- **Offline downloads:** save songs to the device and play them without a connection.
- **Three themes (desktop):** Default, Graphite and Grunge, switchable from the Account page. Your choice is remembered.
- **Turntable player (Grunge):** a vinyl record with the album art as the label, a tonearm that moves with the song, and a collapsible column.
- **Waveform seek bar:** drag across a waveform to jump around the song.
- **Crossfade between songs:** one song fades out as the next fades in, so playback flows without a gap. Set it under Account > Playback. It is off by default.
- **Clean song titles:** tags like "(Official Video)", "Full Song", "Lyrical", "4K" and "HD" are removed from titles.
- **Interests:** pick what you like during setup, or later in Account. Related choices appear as you pick, and Home shows rows for them.
- **Move from Spotify (Windows and Android):** import playlists and Liked Songs. See [below](#move-from-spotify).
- **Desktop app:** an Electron app for Windows and Apple Silicon Macs that brings everything it needs, so there is no setup.
- **Android app:** a native Kotlin app with background playback, downloads, crossfade and the same account.

## How it works

```mermaid
flowchart LR
  A[Web app: React] -->|accounts, playlists, likes, history| S[(Supabase)]
  A -->|search, browse, stream| B[Server: Fastify]
  B -->|search and song addresses| Y[yt-dlp, always loaded]
  B -->|audio, piece by piece| A
  B --> C[(Local audio cache)]
  M[Android app: Kotlin] -->|same account| S
  M -->|on the phone| P[yt-dlp in the app]
```

When you play a song on the desktop:

1. The server asks yt-dlp for the song's address. yt-dlp is loaded once, when the app opens, so this takes about a second.
2. The app gets a short-lived signed ticket for that song and plays from the server, which passes the audio on in small pieces. Nothing is downloaded in full first.
3. If YouTube refuses the address, the server gets a new one and continues from the same byte.
4. Once the song is safely buffered, the next songs are prepared, so skipping is almost instant.
5. Finished songs stay in a size-limited cache. The oldest are deleted first.

The Android app works the same way, but does all of this on the phone.

## Move from Spotify

Open it during setup, or later from Account.

- **Connect Spotify** opens [exportify.app](https://exportify.app) in a separate window. You log in on Spotify's own page, and HarmonyStream presses Export All for you. The window's data is deleted afterwards.
- **Use a file** if you prefer: an Exportify ZIP or CSV, Spotify's own data download, or any CSV with song titles and artists.

Then choose the playlists you want. The import continues if you close and reopen the app, and lists songs it couldn't find.

Exportify is a third-party service, not connected to HarmonyStream or Spotify. You give it permission to read your playlists and Liked Songs, and can remove that in your Spotify account settings. HarmonyStream never reads or stores your Spotify password.

## Crossfade

Songs don't stop and start abruptly. When a track is about to end, HarmonyStream fades the volume out on the current song and fades the next one in, so the music keeps flowing. Skipping cuts straight to the next song.

<img width="607" height="331" alt="image" src="https://github.com/user-attachments/assets/ab4b729e-02dd-4191-be87-478937973bce" />

- **Adjustable:** set the fade from 0 (off, the default) to 12 seconds under Account > Playback.
- **Next song first:** the next song is prepared ahead of time, so it's ready when the fade begins.
- **Transition banner:** while the songs change, a small banner shows the title of the song that's coming up.
- **Works in the background:** the fade runs on a timer rather than on screen redraws, so it keeps going when the window is minimised or in another tab.

## Tech stack

| Part | Built with |
|---|---|
| Web app | React, TypeScript, Vite, React Router, Zustand |
| Server | Fastify, TypeScript, SQLite (better-sqlite3), yt-dlp |
| Accounts and library | Supabase (email sign-in, playlists, likes, history, interests) |
| Desktop | Electron, electron-builder, bundled Python and yt-dlp |
| Android | Kotlin, Jetpack Compose, Media3, Chaquopy (Python and yt-dlp in the app) |

## Project structure

```
web/       React web app (src/, themes, player, pages)
server/    Fastify music engine (routes, yt-dlp worker, streaming, updates)
desktop/   Electron app and installer build
mobile/    Native Android app, with its own README
```

## Getting started

### What you need

- Node.js 22 or newer
- Python 3.11 or newer with yt-dlp: `pip install "yt-dlp[default]"`
- A free [Supabase](https://supabase.com) project with the tables `tracks`, `playlists`, `playlist_tracks`, `likes` and `history`. The columns are listed in [mobile/README.md](mobile/README.md). For sign-up codes, the "Confirm signup" email template must contain `{{ .Token }}`.

### Run it in development

1. Start the server:
   ```
   cd server
   copy .env.example .env
   npm install
   npm run dev
   ```
   The server listens on port 4000.
2. Create `web/.env` with your project's URL and public anon key. Never use a secret or service_role key here.
   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
3. Start the web app in another terminal:
   ```
   cd web
   npm install
   npm run dev
   ```
4. Open the address Vite prints, usually http://localhost:5173.

Run the tests with `npm test` in `server` and in `web`.

### Build the Windows installer

1. Run `npm install` in `server`, `web` and `desktop`.
2. In `desktop`, run `npm run dist`. It builds the server and web app, downloads Python and yt-dlp, checks their checksums, and makes the installer.
3. The installer is created in `desktop/dist`.

To try the app without an installer, run `npm run prepare:app` and then `npm start`.

### Build the Android app

See [mobile/README.md](mobile/README.md). In short: copy `mobile/.env.example` to `mobile/.env`, add the same Supabase URL and key, and run `gradlew.bat assembleRelease` in `mobile`.

## Configuration

Server settings, set as environment variables:

| Variable | What it does | Default |
|---|---|---|
| `PORT` | Port the server listens on | `4000` |
| `AUDIO_CACHE_DIR` | Where downloaded songs are kept | `./data/audio` |
| `AUDIO_CACHE_MB` | Cache size limit; the oldest songs are deleted above it | `1024` |
| `DATABASE_PATH` | SQLite database file | `./data/harmonystream.db` |
| `JWT_SECRET` | Signs stream tickets. Required in production | dev placeholder |
| `CORS_ORIGIN` | Allowed web origins, separated by commas | `http://localhost:5173,http://localhost` |
| `RATE_LIMIT` | Requests per minute from one address | `600` |
| `YTDLP_PYTHON` | The Python that has yt-dlp | `python` |
| `YTDLP_COOKIES` | Optional path to a cookies file for yt-dlp | none |
| `YTDLP_JS_PATH` | Node or Deno for YouTube's JavaScript challenges | the server's own Node |

## Troubleshooting

**"Sign in to confirm you're not a bot".** YouTube sometimes blocks yt-dlp. Retrying, restarting the app, or updating yt-dlp under Account > Music engine usually fixes it. If it keeps happening and you run the server yourself, you can give yt-dlp a cookies file through `YTDLP_COOKIES`. Keep that file outside the project folder and never commit it, because it contains a login session.

**macOS says the app can't be opened or is damaged.** The app isn't signed with a paid Apple account. Use System Settings > Privacy & Security > Open Anyway. If it says "damaged", run `xattr -cr /Applications/HarmonyStream.app` in Terminal.

**The installer shows a SmartScreen warning.** The installer is not code-signed. Choose More info, then Run anyway.

## Disclaimer

HarmonyStream is a personal project for learning and personal use. Respect the terms of the services you stream from. The app does not host or distribute music.

## License

MIT. See [LICENSE](LICENSE).
