import { db } from "../lib/db.js";
import { authorized } from "../lib/auth.js";

// Connection check: confirms the app can reach the Neon database.
// Returns counts only, never student records. Needs the API token like the other routes.
export default async function handler(req, res) {
  if (!(await authorized(req))) return res.status(401).json({ error: "Not authorized" });
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const sql = db();
    const [now] = await sql`SELECT now() AS time, current_database() AS database`;
    const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`;
    const [students] = await sql`SELECT count(*)::int AS n FROM students`;
    return res.status(200).json({
      ok: true,
      database: now.database,
      time: now.time,
      tables: tables.map((t) => t.table_name),
      students: students.n,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ ok: false, error: "Database connection failed" });
  }
}
