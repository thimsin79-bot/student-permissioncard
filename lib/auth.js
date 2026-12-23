// Sign-in for the API: accounts live in the database, sessions are a secure cookie.
// Server-side only.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { db } from "./db.js";

const scrypt = promisify(scryptCb);
const COOKIE = "sid_session";
const SESSION_HOURS = 8;

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return "scrypt$" + salt.toString("hex") + "$" + key.toString("hex");
}

export async function verifyPassword(password, stored) {
  const [kind, saltHex, keyHex] = String(stored || "").split("$");
  if (kind !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

function cookieValue(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

// Returns the signed-in username for this request, or null.
export async function userFromRequest(req) {
  const token = cookieValue(req, COOKIE);
  if (!token) return null;
  const rows = await db()`
    SELECT u.username FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now()`;
  return rows[0] ? rows[0].username : null;
}

// Access check for the API routes: a signed-in session, or the API_TOKEN for scripts.
export async function authorized(req) {
  const expected = process.env.API_TOKEN;
  if (expected && req.headers.authorization === "Bearer " + expected) return true;
  try {
    return (await userFromRequest(req)) !== null;
  } catch (err) {
    console.error(err);
    return false;
  }
}

export async function createSession(res, userId) {
  const token = randomBytes(32).toString("hex");
  await db()`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${sha256(token)}, ${userId}, now() + make_interval(hours => ${SESSION_HOURS}))`;
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`,
  );
}

export async function endSession(req, res) {
  const token = cookieValue(req, COOKIE);
  if (token) await db()`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);
}
