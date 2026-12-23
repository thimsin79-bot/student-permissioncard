import { db } from "../lib/db.js";
import { authorized } from "../lib/auth.js";

const MAX_IDS = 500;

export default async function handler(req, res) {
  if (!(await authorized(req))) return res.status(401).json({ error: "Not authorized" });
  try {
    const sql = db();

    // Record one print job: one row per card printed.
    if (req.method === "POST") {
      const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids : [];
      const clean = ids.map((x) => String(x).trim()).filter((x) => /^\d{1,4}$/.test(x)).map((x) => x.padStart(4, "0"));
      if (!clean.length) return res.status(400).json({ error: "No valid student IDs" });
      if (clean.length > MAX_IDS) return res.status(400).json({ error: "Too many IDs in one print job" });
      await sql`INSERT INTO print_events (student_id) SELECT unnest(${clean}::text[])`;
      return res.status(200).json({ ok: true, count: clean.length });
    }

    // Print count and the date/time of each print, per student.
    if (req.method === "GET") {
      const rows = await sql`
        SELECT student_id, count(*)::int AS total,
               array_agg(printed_at ORDER BY printed_at) AS times
        FROM print_events GROUP BY student_id ORDER BY student_id`;
      return res.status(200).json(rows);
    }

    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Database error" });
  }
}
