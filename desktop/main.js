const { app, BrowserWindow, shell } = require("electron");
const { spawn, execSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const crypto = require("node:crypto");

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (!app.requestSingleInstanceLock()) app.quit();

const packaged = app.isPackaged;
const root = path.resolve(__dirname, "..");
const WEB = packaged ? "http://localhost:4000" : "http://localhost:5173";
const API = "http://localhost:4000/api/health";
const children = [];

const isUp = (url) =>
  new Promise((resolve) => {
    http.get(url, (r) => { r.resume(); resolve(true); }).on("error", () => resolve(false));
  });
const waitFor = async (url, tries = 240) => {
  for (let i = 0; i < tries; i++) {
    if (await isUp(url)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
};
const runDev = (dir) =>
  children.push(spawn("npm run dev", { cwd: path.join(root, dir), shell: true, stdio: "inherit" }));

function startPackagedServer() {
  const res = process.resourcesPath;
  const data = app.getPath("userData");
  fs.mkdirSync(data, { recursive: true });
  const secretFile = path.join(data, "secret.txt");
  if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString("hex"));
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === "path") || "PATH";
  const log = fs.openSync(path.join(data, "server.log"), "a");
  const child = spawn(process.execPath, [path.join(res, "server", "dist", "index.js")], {
    cwd: path.join(res, "server"),
    windowsHide: true,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: "4000",
      JWT_SECRET: fs.readFileSync(secretFile, "utf8").trim(),
      DATABASE_PATH: path.join(data, "data", "harmonystream.db"),
      AUDIO_CACHE_DIR: path.join(data, "audio"),
      WEB_DIST: path.join(res, "web"),
      CORS_ORIGIN: "http://localhost:4000",
      YTDLP_WORKER: "off",
      YTDLP_JS_RUNTIME: "node",
      [pathKey]: path.join(res, "bin") + path.delimiter + (process.env[pathKey] || ""),
    },
  });
  children.push(child);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    title: "HarmonyStream",
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.loadURL(WEB);
}

app.whenReady().then(async () => {
  if (packaged) {
    if (!(await isUp(API))) startPackagedServer();
  } else {
    if (!(await isUp(API))) runDev("server");
    if (!(await isUp(WEB))) runDev("web");
  }
  const ok = await Promise.all([waitFor(API), waitFor(WEB)]);
  if (!ok[0] || !ok[1]) console.error("Server did not start");
  createWindow();
});

const stopChildren = () => {
  for (const c of children) {
    try { execSync(`taskkill /pid ${c.pid} /T /F`, { stdio: "ignore" }); } catch {}
  }
};
app.on("before-quit", stopChildren);
app.on("window-all-closed", () => app.quit());