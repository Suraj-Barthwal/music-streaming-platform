import { BaseWindow, session, WebContentsView } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * exportify.app in a window of its own. The user logs in on Spotify's own page; this file never looks at that page.
 *
 * - Only HOSTS can be opened, and only over https. The address is always on show, taken from the browser itself.
 * - App code runs on exportify.app alone: it presses Export All once and notes the playlists' names.
 * - The pages live in a session kept in memory only. Everything in it, Spotify's login and Exportify's access key
 *   included, is wiped when the window closes.
 */
export const EXPORTIFY = "https://exportify.app";
// challenge.spotify.com is Spotify's "are you human" step during login.
const HOSTS = new Set(["exportify.app", "accounts.spotify.com", "challenge.spotify.com"]);
const MAX_BYTES = 100 * 1024 * 1024;
const BAR = 96;

export function isAllowed(address) {
  try {
    const u = new URL(address);
    return u.protocol === "https:" && HOSTS.has(u.hostname) && !u.port && !u.username && !u.password;
  } catch {
    return false;
  }
}
const isExportify = (address) => isAllowed(address) && new URL(address).hostname === "exportify.app";

/** Runs on exportify.app only: remembers the names it shows, and presses its Export All button once the list is there. */
const HELPER = `(() => {
  if (location.origin !== ${JSON.stringify(EXPORTIFY)} || window.hsSeen) return;
  const cells = new Set(), progress = new Set();
  const seen = window.hsSeen = { cells: [], progress: [], row: '', pressed: false, login: false };
  const button = () => [...document.querySelectorAll('#playlists button')].find(b => !b.closest('tbody') && b.querySelector('[data-icon="file-archive"], [data-icon="file-zipper"]'))
    || document.querySelector('#playlists thead button.text-nowrap');
  const look = () => {
    document.querySelectorAll('#playlists td:nth-child(2)').forEach(e => cells.add(e.textContent.trim().slice(0, 300)));
    document.querySelectorAll('.progress-bar').forEach(e => progress.add(e.textContent.slice(0, 400)));
    seen.cells = [...cells].slice(0, 5000); seen.progress = [...progress].slice(0, 5000);
    seen.login = !!document.getElementById('loginButton');
    const b = !seen.pressed && document.querySelector('#playlists tbody tr') && button();
    if (b && !b.disabled) { seen.pressed = true; setTimeout(() => b.click(), 600); }
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
  document.addEventListener('click', e => {
    if (!e.isTrusted) return;
    const row = e.target.closest && e.target.closest('#playlists tbody tr');
    seen.row = row && row.children[1] ? row.children[1].textContent.trim().slice(0, 300) : '';
  }, true);
  look();
})()`;
const SEEN = `(() => location.origin === ${JSON.stringify(EXPORTIFY)} && window.hsSeen ? JSON.stringify(window.hsSeen) : null)()`;

let current = null;

/** Resolves with { bytes, row, cells, progress }, or null when the window is closed without an export. */
export function connectSpotify(parent) {
  if (current) {
    current.win.focus();
    return current.result;
  }
  const result = run(parent).finally(() => { current = null; });
  if (current) current.result = result;
  return result;
}

function run(parent) {
  // No "persist:" in front, so nothing of it ever reaches the disk.
  const ses = session.fromPartition(`spotify-${crypto.randomUUID()}`, { cache: false });
  ses.setPermissionRequestHandler((_wc, _permission, answer) => answer(false));
  ses.setPermissionCheckHandler(() => false);
  // Every page, however it was reached: links, redirects, forms and scripts.
  ses.webRequest.onBeforeRequest((d, answer) => {
    const refuse = d.resourceType === "mainFrame" && !isAllowed(d.url);
    if (refuse) refused(d.url);
    answer({ cancel: refuse });
  });

  const win = new BaseWindow({ parent, width: 1040, height: 780, minWidth: 560, minHeight: 480, title: "Move from Spotify", backgroundColor: "#0b0c0e", autoHideMenuBar: true });
  win.setMenu(null);
  const bar = new WebContentsView({ webPreferences: { preload: path.join(import.meta.dirname, "bar", "preload.cjs"), partition: "connect-bar" } });
  const page = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const wc = page.webContents;
  current = { win, result: null };
  win.contentView.addChildView(page);
  win.contentView.addChildView(bar);
  const layout = () => {
    const { width, height } = win.getContentBounds();
    bar.setBounds({ x: 0, y: 0, width, height: state.receiving ? height : BAR });
    page.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) });
  };

  const state = { address: `${EXPORTIFY}/`, loading: true, receiving: false, problem: "", hint: "" };
  const show = (change = {}) => {
    Object.assign(state, change);
    if (!bar.webContents.isDestroyed()) bar.webContents.send("state", state);
  };
  function refused(url) {
    let host = url;
    try { host = new URL(url).hostname || url; } catch { /* show it as it is */ }
    show({ problem: `${host} can't be opened here. Log in with your Spotify email and password, or close this window and use your browser.` });
  }

  win.on("resize", layout);
  layout();
  bar.webContents.on("did-finish-load", () => show());
  void bar.webContents.loadFile(path.join(import.meta.dirname, "bar", "index.html"));

  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowed(url)) void wc.loadURL(url);
    else refused(url);
    return { action: "deny" };
  });
  // Refused here, the page before it stays as it was. The network check above catches whatever does not pass this way.
  const guard = (e) => { if (e.isMainFrame !== false && !isAllowed(e.url)) { e.preventDefault(); refused(e.url); } };
  wc.on("will-navigate", guard);
  wc.on("will-redirect", guard);
  wc.on("did-start-loading", () => show({ loading: true }));
  wc.on("did-stop-loading", () => show({ loading: false }));
  const moved = (_e, url) => show({ address: url, problem: "", hint: "" });
  wc.on("did-navigate", moved);
  wc.on("did-navigate-in-page", (e, url, mainFrame) => { if (mainFrame) moved(e, url); });
  wc.on("did-fail-load", (_e, code, _text, _url, mainFrame) => {
    // -3 is a page that was replaced by another one; -20 is one refused above.
    if (mainFrame && code !== -3 && code !== -20) show({ problem: "The page couldn't load. Check your connection and try again." });
  });
  wc.on("render-process-gone", () => show({ problem: "The page stopped working. Close this window and try again." }));

  /** Runs `code` in the page only while that page is exportify.app; the code itself checks once more. */
  const onExportify = (code) => {
    const frame = wc.isDestroyed() ? null : wc.mainFrame;
    return frame && isExportify(frame.url) ? frame.executeJavaScript(code).catch(() => null) : Promise.resolve(null);
  };
  wc.on("dom-ready", () => void onExportify(HELPER));
  // Says what to do when the automatic press did not lead to a file.
  let quietFor = 0;
  let before = "";
  const watch = setInterval(async () => {
    const text = await onExportify(SEEN);
    if (!text || state.receiving) return;
    const seen = JSON.parse(text);
    quietFor = text === before ? quietFor + 1 : 0;
    before = text;
    const hint = seen.login ? "login" : seen.pressed ? (quietFor > 20 ? "press" : "exporting") : quietFor > 8 ? "press" : "";
    if (hint !== state.hint) show({ hint });
  }, 1_000);

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "harmonystream-export-"));
  return new Promise((resolve) => {
    let answer = null;
    ses.on("will-download", (_e, item) => {
      const url = item.getURL();
      if (answer || state.receiving || !(url.startsWith(`blob:${EXPORTIFY}/`) && isExportify(wc.getURL()))) return item.cancel();
      const file = path.join(folder, "export");
      item.setSavePath(file);
      item.on("updated", () => { if (item.getReceivedBytes() > MAX_BYTES) item.cancel(); });
      show({ receiving: true });
      layout();
      item.once("done", async (_e2, how) => {
        try {
          if (how !== "completed" || fs.statSync(file).size > MAX_BYTES) throw new Error(how);
          const seen = JSON.parse((await onExportify(SEEN)) ?? "{}");
          answer = { bytes: fs.readFileSync(file), row: /\.csv$/i.test(item.getFilename()) ? String(seen.row ?? "") : "", cells: seen.cells ?? [], progress: seen.progress ?? [] };
          win.close();
        } catch {
          show({ receiving: false, problem: "The export couldn't be read. Press Export All again." });
          layout();
        }
      });
    });

    win.on("closed", async () => {
      clearInterval(watch);
      if (!wc.isDestroyed()) wc.close();
      if (!bar.webContents.isDestroyed()) bar.webContents.close();
      fs.rmSync(folder, { recursive: true, force: true });
      await Promise.allSettled([ses.clearStorageData(), ses.clearCache(), ses.clearAuthCache()]);
      if (!parent.isDestroyed()) parent.focus();
      resolve(answer);
    });
    void wc.loadURL(`${EXPORTIFY}/`).catch(() => {});
  });
}
