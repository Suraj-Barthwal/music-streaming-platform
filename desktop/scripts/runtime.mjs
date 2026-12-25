// Puts the music engine's own Python and yt-dlp in desktop/runtime, so the app needs neither installed on the PC.
// Every download is pinned and checked. To move to newer versions, change the lines below.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const PYTHON = {
  version: "3.14.11",
  url: "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip",
  sha256: "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964",
};
const PACKAGES = JSON.parse(readFileSync(new URL("./packages.json", import.meta.url), "utf8"));

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const home = join(desktop, "runtime");
const wanted = JSON.stringify({ PYTHON, PACKAGES });
const stamp = join(home, "stamp.json");
if (existsSync(stamp) && readFileSync(stamp, "utf8") === wanted) {
  console.log("runtime: up to date");
  process.exit(0);
}

async function download(url, sha256) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = createHash("sha256").update(bytes).digest("hex");
  if (got !== sha256) throw new Error(`${url}: checksum mismatch (${got})`);
  return bytes;
}
function unpack(bytes, dir, keep = () => true) {
  const root = resolve(dir) + sep;
  for (const [name, data] of Object.entries(unzipSync(bytes, { filter: (f) => !f.name.endsWith("/") && keep(f.name) }))) {
    const to = resolve(dir, name);
    if (!to.startsWith(root)) throw new Error(`bad path in archive: ${name}`);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, data);
  }
}

const tmp = join(desktop, "runtime.tmp");
rmSync(tmp, { recursive: true, force: true });
const python = join(tmp, "python");
const site = join(python, "Lib", "site-packages");
// Parts of Python the worker never touches.
const UNUSED = /^(pythonw\.exe|sqlite3\.dll|_sqlite3\.pyd|winsound\.pyd|libtommath\.dll|_remote_debugging\.pyd)$/;
const [base, ...wheels] = await Promise.all([download(PYTHON.url, PYTHON.sha256), ...PACKAGES.map((p) => download(p.url, p.sha256))]);
unpack(base, python, (n) => !UNUSED.test(n));
for (const w of wheels) unpack(w, site, (n) => !/\.data\//.test(n));
writeFileSync(join(python, "python314._pth"), "python314.zip\n.\nLib\\site-packages\n");
// Compiled ahead of time: the installed folder may be read-only, and compiling at each start would be slow. -s keeps this computer's folder names out of the result.
execFileSync(join(python, "python.exe"), ["-m", "compileall", "-q", "-j", "0", "--invalidation-mode", "unchecked-hash", "-s", tmp, site], { stdio: "inherit" });
rmSync(home, { recursive: true, force: true });
try { renameSync(tmp, home); } catch { cpSync(tmp, home, { recursive: true }); rmSync(tmp, { recursive: true, force: true }); }
writeFileSync(stamp, wanted);
console.log(`runtime: Python ${PYTHON.version}, ${PACKAGES.map((p) => `${p.name} ${p.version}`).join(", ")}`);
