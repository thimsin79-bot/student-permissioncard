import { db } from "../lib/db.js";
import { hashPassword, verifyPassword, createSession, endSession, userFromRequest } from "../lib/auth.js";

// Sign-in for the app.
//   GET                                 -> { setup, user }   setup = no account exists yet
//   POST {action:"setup", username, password} -> create the first (admin) account, then sign in
//   POST {action:"login", username, password} -> sign in
//   POST {action:"logout"}              -> end the session
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async function handler(req, res) {
  try {
    const sql = db();

    if (req.method === "GET") {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM users`;
      return res.status(200).json({ setup: n === 0, user: await userFromRequest(req) });
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed" });
    }

    const action = String((req.body && req.body.action) || "");
    const username = String((req.body && req.body.username) || "").trim();
    const password = String((req.body && req.body.password) || "");

    if (action === "logout") {
      await endSession(req, res);
      return res.status(200).json({ ok: true });
    }

    if (action === "setup") {
      if (username.length < 3) return res.status(400).json({ error: "Username must be at least 3 characters." });
      if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
      const hash = await hashPassword(password);
      // Only succeeds while no account exists, so two requests cannot both create the first account.
      const rows = await sql`
        INSERT INTO users (username, password_hash)
        SELECT ${username}, ${hash} WHERE NOT EXISTS (SELECT 1 FROM users)
        RETURNING id, username`;
      if (!rows[0]) return res.status(409).json({ error: "An account already exists. Sign in instead." });
      await createSession(res, rows[0].id);
      return res.status(200).json({ ok: true, user: rows[0].username });
    }

    if (action === "login") {
      const rows = await sql`SELECT id, username, password_hash FROM users WHERE lower(username) = lower(${username})`;
      const user = rows[0];
      const ok = user && (await verifyPassword(password, user.password_hash));
      if (!ok) {
        await wait(1000); // slows down guessing
        return res.status(401).json({ error: "Wrong username or password." });
      }
      await createSession(res, user.id);
      return res.status(200).json({ ok: true, user: user.username });
    }

    return res.status(400).json({ error: "Unknown action." });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Server error. Check the database connection." });
  }
}
