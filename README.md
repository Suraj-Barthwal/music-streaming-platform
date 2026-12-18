# HarmonyStream

A personal music streaming app with a Spotify-style web interface, three visual themes and desktop installers for Windows and Mac.

![React](https://img.shields.io/badge/React-TypeScript-61dafb?logo=react&logoColor=white)
![Fastify](https://img.shields.io/badge/Server-Fastify-000000?logo=fastify&logoColor=white)
![Electron](https://img.shields.io/badge/Desktop-Electron-47848f?logo=electron&logoColor=white)
![Supabase](https://img.shields.io/badge/Accounts-Supabase-3ecf8e?logo=supabase&logoColor=white)

**[Download for Windows]([https://github.com/Suraj-Barthwal/music-streaming-platform/releases/latest](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/download/v3.0.0/HarmonyStream-Setup-1.0.0.exe))** | **[Download for Mac (Apple Silicon)]([https://github.com/Suraj-Barthwal/music-streaming-platform/releases/latest](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/download/v3.0.0/HarmonyStream-1.0.0-arm64.dmg))**

**Jump to:** [Windows SmartScreen warning](#windows-protected-your-pc-smartscreen) | [Windows Smart App Control](#smart-app-control-blocked-an-app-that-may-be-unsafe) | [Install on Mac](#installing-on-mac) | [Verify your download](#check-that-your-download-is-genuine)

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

Each release lists the installer's SHA-256 checksum. To compare it with your download, run this in PowerShell in the folder with the installer:

```
Get-FileHash .\HarmonyStream-Setup-1.0.0.exe -Algorithm SHA256
```

## Installing on Mac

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

- **Search and play:** find songs and artists and start playing within seconds. The server starts fetching a song as soon as you pick it.
- **Home page:** a time-based greeting, quick tiles, "Jump back in" from your history and "Made for you" built from your likes and listening.
- **Playlists and likes:** create playlists, add songs from any list, and keep a Liked Songs collection. Playlist covers come from the first song.
- **Offline downloads:** save songs to the device and play them without a connection.
- **Three themes:** Default, Graphite and Grunge, switchable from the Account page. Your choice is remembered.
- **Turntable player (Grunge):** a vinyl record with the album art as the label, a tonearm that moves with the song, and a collapsible column.
- **Waveform seek bar:** drag across a waveform to jump around the song.
- **Crossfade between songs:** one song fades out as the next fades in, so playback flows without a gap. You can adjust it in the playback settings. <!-- CHECK: where the setting lives and whether it can be turned off -->
- **Clean song titles:** tags like "(Official Video)", "Full Song", "Lyrical", "4K" and "HD" are removed from titles.
- **Onboarding:** pick the genres and artists you like and the Home page starts with them.
- **Desktop app:** an Electron installer for Windows and for Apple Silicon Macs that bundles the server, so you can run the whole app with no setup.

## How it works

```mermaid
flowchart LR
  A[Web app: React] -->|accounts, playlists, likes, history| S[(Supabase)]
  A -->|search, browse, stream| B[Server: Fastify]
  B -->|search and audio| Y[yt-dlp]
  B --> C[(Local audio cache)]
  C -->|audio| A
```

When you play a song:

1. The app asks the server to warm up the song, which starts the download early.
2. The app asks for a short-lived signed ticket, valid for 10 minutes and tied to that song.
3. The app plays the audio from the server using that ticket.
4. The server keeps the downloaded file in a size-limited cache. When the cache is over its limit, it deletes the oldest files first.

## Crossfade

Songs don't stop and start abruptly. When a track is about to end, or you skip to the next one, HarmonyStream fades the volume out on the current song and fades the next one in, so the music keeps flowing.

<img width="607" height="331" alt="image" src="https://github.com/user-attachments/assets/ab4b729e-02dd-4191-be87-478937973bce" />

- **Adjustable:** the fade length is a setting. <!-- CHECK: range in seconds, the default, and whether "off" is possible, plus the page it's on (Account?) -->
- **Next song first:** the server starts fetching the next song ahead of time, so it's ready when the fade begins.
- **Transition banner:** while the songs change, a small banner shows the title of the song that's coming up.
- **Works in the background:** the fade runs on a timer rather than on screen redraws, so it keeps going when the window is minimised or in another tab.

## Tech stack

| Part | Built with |
|---|---|
| Web app | React, TypeScript, Vite, React Router, Zustand |
| Server | Fastify, TypeScript, SQLite (better-sqlite3), yt-dlp |
| Accounts and library | Supabase (email sign-in, playlists, likes, history) |
| Desktop | Electron, electron-builder (Windows installer) |
| Android (in progress) | Capacitor project in `web/android` |

## Project structure

```
web/       React web app (src/, themes, player, pages)
server/    Fastify music engine (routes, yt-dlp wrapper, audio cache)
desktop/   Electron wrapper and installer config
docs/      Screenshots
```

## Getting started

### What you need

- Node.js (current LTS)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) available on your PATH
- A free [Supabase](https://supabase.com) project <!-- CHECK: exact setup steps and table names -->

### Run it in development

1. Start the server:
   ```
   cd server
   copy .env.example .env
   npm install
   npm run dev
   ```
   The server listens on port 4000.
2. Start the web app in another terminal:
   ```
   cd web
   npm install
   npm run dev
   ```
   Create `web/.env` with your Supabase URL and anon key first. <!-- CHECK: exact variable names -->
3. Open the address Vite prints, usually http://localhost:5173.

### Build the Windows installer

1. Build the web app: `cd web`, then `npm run build`.
2. Put `yt-dlp.exe` and `node.exe` in `desktop/bin`.
3. Build: `cd desktop`, then `npx electron-builder --win`.
4. The installer is created in `desktop/dist`.

## Configuration

Server settings, set as environment variables:

| Variable | What it does | Default |
|---|---|---|
| `PORT` | Port the server listens on | `4000` |
| `AUDIO_CACHE_DIR` | Where downloaded songs are kept | `./data/audio` |
| `AUDIO_CACHE_MB` | Cache size limit; the oldest songs are deleted above it | `1024` |
| `DATABASE_PATH` | SQLite database file | `./data/harmonystream.db` |
| `JWT_SECRET` | Signs stream tickets. Required in production | dev placeholder |
| `CORS_ORIGIN` | Allowed web origin | `http://localhost:5173` |
| `YTDLP_COOKIES` | Optional path to a cookies file for yt-dlp | none |
| `YTDLP_JS_RUNTIME` | JavaScript runtime yt-dlp uses | `node` |

## Troubleshooting

**"Sign in to confirm you're not a bot".** YouTube sometimes blocks yt-dlp. Retrying, restarting the app, or updating yt-dlp usually fixes it. If it keeps happening, you can give yt-dlp a cookies file through `YTDLP_COOKIES`. Keep that file outside the project folder and never commit it, because it contains a login session.

**macOS says the app can't be opened or is damaged.** The app isn't signed with a paid Apple account. Use System Settings > Privacy & Security > Open Anyway. If it says "damaged", run `xattr -cr /Applications/HarmonyStream.app` in Terminal.

**The installer shows a SmartScreen warning.** The installer is not code-signed. Choose More info, then Run anyway.

## Disclaimer

HarmonyStream is a personal project for learning and personal use. Respect the terms of the services you stream from. The app does not host or distribute music.

## License

MIT. See [LICENSE](LICENSE).
