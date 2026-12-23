// Load the student roster from data/students.js into Neon.
// Usage (from the project folder):
//   DATABASE_URL="postgres://..." node scripts/import-roster.mjs
// Safe to run again: existing students are updated by ID.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { db, cleanStudent, saveStudent } from "../lib/db.js";

const here = dirname(fileURLToPath(import.meta.url));
const text = readFileSync(join(here, "..", "data", "students.js"), "utf8");
const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
const roster = JSON.parse(json).students;

const sql = db();
let saved = 0;
const problems = [];
for (const s of roster) {
  const { value, error } = cleanStudent(s);
  if (error) { problems.push(`ID ${s.id}: ${error}`); continue; }
  await saveStudent(sql, value);
  saved++;
}
console.log(`Imported ${saved} of ${roster.length} students.`);
if (problems.length) console.log("Skipped:\n" + problems.join("\n"));
