import { db } from "../lib/db.js";
import { authorized } from "../lib/auth.js";

const TYPES = ["print", "add", "edit", "delete", "import", "reset", "settings", "login"];

export default async function handler(req, res) {
  if (!(await authorized(req))) return res.status(401).json({ error: "Not authorized" });
  try {
    const sql = db();

    if (req.method === "GET") {
      const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 500));
      const rows = await sql`SELECT id, at, type, details FROM activity_log ORDER BY at DESC LIMIT ${limit}`;
      return res.status(200).json(rows);
    }

    if (req.method === "POST") {
      const type = String((req.body && req.body.type) || "");
      const details = String((req.body && req.body.details) || "").slice(0, 2000);
      if (!TYPES.includes(type)) return res.status(400).json({ error: "Unknown log type" });
      await sql`INSERT INTO activity_log (type, details) VALUES (${type}, ${details})`;
      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      await sql`DELETE FROM activity_log`;
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Database error" });
  }
}
