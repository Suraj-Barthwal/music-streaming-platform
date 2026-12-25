// Builds everything fresh, so that the app never contains old code.
//   node scripts/build.mjs            music runtime, server, web app and stage/ (enough for `npm start`)
//   node scripts/build.mjs --installer   the same, then the Windows installer in dist/
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const desktop = resolve(import.meta.dirname, "..");
const root = resolve(desktop, "..");
const stage = join(desktop, "stage", "server");

const run = (what, command, cwd) =>
  new Promise((ok) => {
    const lines = [];
    const p = spawn(command, { cwd, shell: true, stdio: ["ignore", "pipe", "pipe"] });
    for (const s of [p.stdout, p.stderr]) s.on("data", (d) => lines.push(d));
    p.on("close", (code) => {
      console.log(`\n== ${what}: ${code === 0 ? "done" : "failed"}`);
      if (code === 0) return ok();
      console.error(Buffer.concat(lines).toString());
      process.exit(code ?? 1);
    });
  });

rmSync(join(root, "server", "dist"), { recursive: true, force: true });
rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, "tools"), { recursive: true });
for (const f of ["package.json", "package-lock.json"]) cpSync(join(root, "server", f), join(stage, f));
// None of these needs another, so they run side by side.
await Promise.all([
  run("Python and yt-dlp", "node scripts/runtime.mjs", desktop),
  run("Music server", "npm run build", join(root, "server")),
  run("Web app", "npm run build", join(root, "web")),
  run("Server packages", "npm ci --omit=dev --no-audit --no-fund", stage),
]);
cpSync(join(root, "server", "dist"), join(stage, "dist"), { recursive: true });
cpSync(join(root, "server", "tools", "ytworker.py"), join(stage, "tools", "ytworker.py"));

// Nothing private may ever travel with the app. afterPack.js looks at the finished app once more, inside the files too.
const secret = /^(\.env.*|cookies.*\.txt|.*\.db|.*\.pem|secret\.txt)$/i;
const look = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((f) => f.isFile() && secret.test(f.name) && !f.parentPath.includes("certifi") && !/[\\/]tests?([\\/]|$)/.test(f.parentPath)) // afterPack.js leaves test folders out
  .map((f) => join(f.parentPath, f.name));
const parts = [stage, join(root, "web", "dist"), join(desktop, "runtime")].filter(existsSync);
const found = parts.flatMap(look);
if (found.length) {
  console.error("These files must not be in the app:\n" + found.join("\n"));
  process.exit(1);
}

if (process.argv.includes("--installer")) await run("Installer", "npx electron-builder --win --x64 --publish never", desktop);
