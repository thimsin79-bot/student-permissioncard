// Apply db/schema.sql to the Neon database.
// Uses the DIRECT (unpooled) connection, as recommended for schema changes.
// Usage (from the project folder):
//   node --env-file=.env.local scripts/apply-schema.mjs
// Safe to run again: every statement uses IF NOT EXISTS.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set (run with --env-file=.env.local)");

const here = dirname(fileURLToPath(import.meta.url));
const text = readFileSync(join(here, "..", "db", "schema.sql"), "utf8");

// Drop comment lines, then split into single statements.
const statements = text
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean);

const sql = neon(url);
for (const stmt of statements) {
  await sql.query(stmt);
  console.log("ok:", stmt.split("\n")[0].slice(0, 80));
}
console.log(`Applied ${statements.length} statements.`);
