// One-off import: copies articles from the old repository layout into content/<module>/<id>-<slug>.md,
// resolving duplicates and misplaced files. Usage: node scripts/import.mjs <old-repo> <content-dir>
import fs from "node:fs";
import path from "node:path";

const [, , SRC, OUT] = process.argv;

// Decisions recorded in the inventory (7 Dec 2026).
const SKIP = new Set([
  "module 21/21.5-tests-in-ci-and-flaky-tests.md",   // kept: 21.5-flaky-tests-and-the-suite-in-ci (cited by 25.1b/25.1c)
  "module 22/22.1a-cpu-profiling.md",                // kept: 22.1a-where-the-cpu-goes (22.1b cites its GC at 14%)
  "module 22/22.1a-where-the-time-goes.md",
]);
const RENAME = { "4.1-sessions-and-tokens.md": "4.1a-sessions-and-tokens.md" };
const ID_RE = /^(\d+)\.(\d+)([a-z]?)-(.+)\.md$/;

const seen = new Map();
const log = [];
for (const dir of fs.readdirSync(SRC).sort()) {
  const full = path.join(SRC, dir);
  if (!dir.startsWith("module ") || !fs.statSync(full).isDirectory()) continue;
  for (const file of fs.readdirSync(full).sort()) {
    const rel = `${dir}/${file}`;
    if (!file.endsWith(".md")) continue;
    if (SKIP.has(rel)) { log.push(`skip (duplicate version) ${rel}`); continue; }
    const name = RENAME[file] ?? file;
    const m = name.match(ID_RE);
    if (!m) { log.push(`skip (old course format, superseded) ${rel}`); continue; }
    const id = `${m[1]}.${m[2]}${m[3]}`;
    const body = fs.readFileSync(path.join(full, file), "utf8");
    if (seen.has(id)) {
      if (seen.get(id) !== body) throw new Error(`conflicting copies of ${id}`);
      log.push(`skip (identical copy) ${rel}`); continue;
    }
    seen.set(id, body);
    const modDir = path.join(OUT, `module-${m[1].padStart(2, "0")}`);
    fs.mkdirSync(modDir, { recursive: true });
    fs.writeFileSync(path.join(modDir, name), body.replace(/\r\n/g, "\n"));
    if (dir !== `module ${m[1]}` || name !== file) log.push(`moved ${rel} -> module-${m[1].padStart(2, "0")}/${name}`);
  }
}
console.log(log.join("\n"));
console.log(`\n${seen.size} articles imported`);
