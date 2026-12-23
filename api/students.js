import { db, toStudent, cleanStudent, saveStudent } from "../lib/db.js";
import { authorized } from "../lib/auth.js";

export default async function handler(req, res) {
  if (!(await authorized(req))) return res.status(401).json({ error: "Not authorized" });
  try {
    const sql = db();

    if (req.method === "GET") {
      const rows = await sql`SELECT * FROM students ORDER BY id`;
      return res.status(200).json(rows.map(toStudent));
    }

    if (req.method === "POST") {
      const { value, error } = cleanStudent(req.body);
      if (error) return res.status(400).json({ error });
      await saveStudent(sql, value);
      return res.status(200).json({ ok: true, id: value.id });
    }

    if (req.method === "DELETE") {
      const id = String(req.query.id || "").trim();
      if (!/^\d{1,4}$/.test(id)) return res.status(400).json({ error: "Invalid ID" });
      await sql`DELETE FROM students WHERE id = ${id.padStart(4, "0")}`;
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Database error" });
  }
}
