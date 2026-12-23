// Run the app locally: static pages + /api routes, the same way Vercel serves them.
//   npm start          (reads .env.local; open http://localhost:3000)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import studentsHandler from "../api/students.js";
import photosHandler from "../api/photos.js";
import authHandler from "../api/auth.js";
import healthHandler from "../api/health.js";
import { vercelAdapter } from "./vercel-adapter.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 3000);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
// Only these folders/files are ever served as static pages. Data, scripts, lib, db and secrets are not.
// data/students.js is the local roster (git-ignored); served only on this machine's localhost.
const PUBLIC_FILES = ["index.html", "app.js", "dashboard.js", "log.js", "login.js", "reports.js", "styles.css", "data/students.js"];

const apiRoutes = {
  "/api/students": vercelAdapter(studentsHandler),
  "/api/photos": vercelAdapter(photosHandler),
  "/api/auth": vercelAdapter(authHandler),
  "/api/health": vercelAdapter(healthHandler),
};

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://local").pathname;
  if (apiRoutes[path]) return apiRoutes[path](req, res);

  const file = path === "/" ? "index.html" : decodeURIComponent(path.slice(1));
  if (!PUBLIC_FILES.includes(file) && !file.startsWith("assets/")) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  if (file.startsWith("assets/") && (file.includes("..") || file.startsWith("assets/."))) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  try {
    const body = await readFile(join(root, file));
    res.setHeader("Content-Type", TYPES[extname(file)] || "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("Not found");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`App running at http://localhost:${PORT}`);
});
