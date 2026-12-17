# HarmonyStream

A personal music streaming app: search songs, build playlists, like and download tracks, and get recommendations.

- **web/**: React + TypeScript front end with three themes (Default, Graphite, Grunge). Accounts, playlists and likes are stored in Supabase.
- **server/**: Fastify + TypeScript music engine. It uses yt-dlp to search and fetch audio, with a size-limited local cache.
- **desktop/**: Electron wrapper that bundles the server and web app into a Windows installer.

## Run it in development

1. `cd server`, copy `.env.example` to `.env`, then `npm install` and `npm run dev`.
2. `cd web`, create `.env` with your `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then `npm install` and `npm run dev`.
3. Optional desktop app: put yt-dlp.exe and node.exe in `desktop/bin`, build `web`, then `cd desktop`, `npm install` and `npx electron-builder --win`.

## Notes

- Never commit `.env` files or a YouTube cookies file. If yt-dlp needs cookies, keep the file outside the project and set `YTDLP_COOKIES` to its path.
- Windows installers are not code-signed, so SmartScreen shows a warning. Choose More info, then Run anyway.
- For personal use. Respect the terms of the services you stream from.