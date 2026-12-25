const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

// Copies the server's node_modules into the app, leaving out files that are never used at runtime.
const SKIP_DIRS = new Set(["docs", "test", "tests", "__tests__", "example", "examples", "benchmark", "benchmarks", ".github"]);
const SKIP_FILES = /(\.map|\.d\.ts|\.d\.mts|\.d\.cts)$|^(readme|changelog|history|contributing)(\.[a-z]+)?$/i;
const SQLITE_JUNK = /\.(pdb|obj|iobj|ipdb|lib|exp|tlog|vcxproj|filters|sln|mk|gypi)$/i;

exports.default = async function (context) {
  const from = path.join(__dirname, "stage", "server", "node_modules");
  const to = path.join(context.appOutDir, "resources", "server", "node_modules");
  let skipped = 0;
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(from, src).split(path.sep);
      const name = rel[rel.length - 1];
      const isDir = fs.statSync(src).isDirectory();
      let drop = false;
      if (rel.length > 1) {
        if (isDir && SKIP_DIRS.has(name)) drop = true;
        if (!isDir && SKIP_FILES.test(name)) drop = true;
      }
      if (rel[0] === "better-sqlite3" && rel.length > 1) {
        if (rel[1] === "deps" || rel[1] === "src") drop = true;
        if (isDir && (name === "obj" || name === ".deps" || name === "deps")) drop = true;
        if (!isDir && SQLITE_JUNK.test(name)) drop = true;
        if (rel[1] === "prebuilds" && rel.length > 2 && !rel[2].startsWith("win32-x64")) drop = true;
      }
      if (drop) skipped++;
      return !drop;
    },
  });
  console.log("  - copied server node_modules into the app (left out " + skipped + " unused items)");
  checkPrivate(path.join(context.appOutDir, "resources"));
};

// Compilers like to write the folder names of the computer they run on, and with them its owner's name, into files.
// Runs on the finished app, before the installer is made from it.
function checkPrivate(dir) {
  const me = os.homedir();
  const forms = [me, me.replaceAll("\\", "/"), me.replaceAll("\\", "\\\\")];
  const found = fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name))
    .filter((f) => { const b = fs.readFileSync(f); return /^\.env/i.test(path.basename(f)) || forms.some((x) => b.includes(x)); });
  if (found.length) throw new Error("These files name this computer's user or hold settings, and must not be in the app:\n" + found.slice(0, 20).join("\n"));
}