# HarmonyStream

A personal music streaming app with a Spotify-style web interface, three visual themes (one with a spinning vinyl turntable) and a Windows desktop installer.

![React](https://img.shields.io/badge/React-TypeScript-61dafb?logo=react&logoColor=white)
![Fastify](https://img.shields.io/badge/Server-Fastify-000000?logo=fastify&logoColor=white)
![Electron](https://img.shields.io/badge/Desktop-Electron-47848f?logo=electron&logoColor=white)
![Supabase](https://img.shields.io/badge/Accounts-Supabase-3ecf8e?logo=supabase&logoColor=white)

**[Download the Windows installer](https://github.com/Suraj-Barthwal/music-streaming-platform/releases/latest)**

## Screenshots

### Default theme
![Default theme](docs/screenshots/home-default.png)
Dark and green, with a floating glass player bar.

### Graphite theme
![Graphite theme](docs/screenshots/home-graphite.png)
A calmer grey-blue take on the same layout.

### Grunge theme
![Grunge theme](docs/screenshots/home-grunge.png)
Square corners, rough borders and a turntable on the right.

### The turntable
![The turntable](docs/screenshots/turntable.png)
The vinyl spins while a song plays, and the tonearm drops onto the record and creeps inward as the song progresses.

### Search, playlists and offline
![Search](docs/screenshots/search.png)
![Playlist](docs/screenshots/playlist.png)
![Offline](docs/screenshots/offline.png)

### Theme picker
![Theme picker](docs/screenshots/themes.png)

## Features

- **Search and play:** find songs and artists and start playing within seconds. The server starts fetching a song as soon as you pick it.
- **Home page:** a time-based greeting, quick tiles, "Jump back in" from your history and "Made for you" built from your likes and listening.
- **Playlists and likes:** create playlists, add songs from any list, and keep a Liked Songs collection. Playlist covers come from the first song.
- **Offline downloads:** save songs to the device and play them without a connection.
- **Three themes:** Default, Graphite and Grunge, switchable from the Account page. Your choice is remembered.
- **Turntable player (Grunge):** a vinyl record with the album art as the label, a tonearm that moves with the song, and a collapsible column.
- **Waveform seek bar:** drag across a waveform to jump around the song.
- **Crossfade and transition banner:** smooth changes between songs, with a banner showing what is next.
- **Clean song titles:** tags like "(Official Video)", "Full Song", "Lyrical", "4K" and "HD" are removed from titles.
- **Onboarding:** pick the genres and artists you like and the Home page starts with them.
- **Desktop app:** an Electron installer that bundles the server, so you can run the whole app on a PC with no setup.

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

**The installer shows a SmartScreen warning.** The installer is not code-signed. Choose More info, then Run anyway.

## Disclaimer

HarmonyStream is a personal project for learning and personal use. Respect the terms of the services you stream from. The app does not host or distribute music.

## License

<!-- CHECK: add a license, for example MIT -->
