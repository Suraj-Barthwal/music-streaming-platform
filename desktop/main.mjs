import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { connectSpotify } from "./connect.mjs";

const here = import.meta.dirname;
const packaged = app.isPackaged;
// The page's address never changes: the login, downloads and settings are stored under it. The music server itself gets
// any free port, and Chromium is told to look there, so another program on port 4000 cannot get in the way.
const ORIGIN = "http://localhost:4000";
const port = await freePort();

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.commandLine.appendSwitch("host-resolver-rules", `MAP localhost:4000 127.0.0.1:${port}`);

let win = null;
let server = null;
let leaving = false;

function freePort() {
  return new Promise((ok, fail) => {
    const s = net.createServer().once("error", fail);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
}

/** Where things are: in the installed app, or in this repository after `npm run prepare:app`. */
const from = (inApp, inRepo) => (packaged ? path.join(process.resourcesPath, inApp) : path.join(here, inRepo));

function startServer() {
  const data = app.getPath("userData");
  fs.mkdirSync(data, { recursive: true });
  const secretFile = path.join(data, "secret.txt");
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"));
  const logFile = path.join(data, "server.log");
  try { if (fs.statSync(logFile).size > 5_000_000) fs.renameSync(logFile, `${logFile}.old`); } catch { /* no log yet */ }
  const log = fs.openSync(logFile, "a");
  const dir = from("server", "stage/server");
  const child = spawn(process.execPath, [path.join(dir, "dist", "index.js")], {
    cwd: dir,
    windowsHide: true,
    // The server leaves when its input closes, which Windows does for us even if this app crashes.
    stdio: ["pipe", log, log],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      EXIT_WITH_PARENT: "1",
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(port),
      RATE_LIMIT: "6000", // one user, and an import asks often
      JWT_SECRET: fs.readFileSync(secretFile, "utf8").trim(),
      DATABASE_PATH: path.join(data, "data", "harmonystream.db"),
      AUDIO_CACHE_DIR: path.join(data, "audio"),
      WEB_DIST: from("web", "../web/dist"),
      CORS_ORIGIN: ORIGIN,
      YTDLP_PYTHON: path.join(from("python", "runtime/python"), "python.exe"),
      YTDLP_BUILT_IN: JSON.parse(fs.readFileSync(path.join(here, "scripts", "packages.json"), "utf8")).find((p) => p.name === "yt-dlp").version,
      YTDLP_JS_PATH: process.execPath,
    },
  });
  fs.closeSync(log);
  child.stdin.on("error", () => {});
  const startedAt = Date.now();
  child.on("exit", () => {
    if (server !== child) return;
    server = null;
    // Something killed it: start it again, on the same port, unless it cannot run at all.
    if (!leaving && Date.now() - startedAt > 10_000) startServer();
  });
  server = child;
}

async function serverReady() {
  for (let i = 0; i < 1200 && server; i++) {
    const ok = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

const isOurs = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };
const openInBrowser = (url) => { if (/^https:\/\//i.test(url)) void shell.openExternal(url); };

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0b0c0e",
    autoHideMenuBar: true,
    title: "HarmonyStream",
    // Music and imports carry on while the window is minimised. Sound may start by itself, so it is warmed up at launch.
    webPreferences: { preload: path.join(here, "preload.cjs"), backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required" },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { openInBrowser(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => { if (!isOurs(e.url)) { e.preventDefault(); openInBrowser(e.url); } });
  win.on("closed", () => { win = null; });
}

ipcMain.handle("connect-spotify", (e) => {
  if (!win || e.sender !== win.webContents || !isOurs(e.senderFrame?.url)) throw new Error("not allowed");
  return connectSpotify(win);
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(async () => {
    startServer();
    createWindow();
    if (await serverReady()) return void (win && (await win.loadURL(ORIGIN)));
    if (leaving) return;
    dialog.showErrorBox("HarmonyStream couldn't start", `The music server didn't start. Try again, or reinstall the app.\n\nDetails: ${path.join(app.getPath("userData"), "server.log")}`);
    app.quit();
  });
}

app.on("window-all-closed", () => app.quit());
app.on("will-quit", (e) => {
  leaving = true;
  const child = server;
  if (!child) return;
  e.preventDefault();
  const done = () => { clearTimeout(timer); server = null; app.quit(); };
  // It normally stops by itself at once. If it hangs, end it and what it started.
  const timer = setTimeout(() => { try { execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); } catch { /* gone already */ } done(); }, 3_000);
  child.removeAllListeners("exit");
  child.once("exit", done);
  child.stdin.end();
});
