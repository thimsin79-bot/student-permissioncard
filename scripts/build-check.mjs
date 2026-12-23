// "Build" for this static app: checks that every JavaScript file parses,
// and that the schema file exists and has its tables. No bundling is needed.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dirs = ["", "api", "lib", "scripts"];
let files = [];
for (const d of dirs) {
  for (const f of readdirSync(join(root, d), { withFileTypes: true })) {
    if (f.isFile() && /\.(m?js)$/.test(f.name)) files.push(join(d, f.name));
  }
}
// Exclude the generated neon config (it is TypeScript-free ESM, but owned by Neon) and data files.
files = files.filter((f) => !f.endsWith("neon.ts") && !f.includes("data"));

let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ["--check", join(root, f)], { stdio: "pipe" });
    console.log("ok    ", relative(root, join(root, f)));
  } catch (err) {
    failed++;
    console.log("FAIL  ", f, "\n", String(err.stderr || err.message));
  }
}

const schema = readFileSync(join(root, "db", "schema.sql"), "utf8");
for (const table of ["students", "print_events", "activity_log"]) {
  const ok = new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`).test(schema);
  if (!ok) failed++;
  console.log(ok ? "ok    " : "FAIL  ", `schema table ${table}`);
}

console.log(failed === 0 ? `\nBuild check passed (${files.length} JavaScript files).` : `\nBuild check failed (${failed}).`);
process.exit(failed === 0 ? 0 : 1);
