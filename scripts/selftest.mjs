// End-to-end check of the Neon wiring, run locally against the real Neon branch.
//   node --env-file=.env.local scripts/selftest.mjs
// Starts a small local server that serves /api/* with the same handlers Vercel uses,
// then calls: students (Postgres), photos (object storage), and auth.
// Test records use ID 9999 and are removed at the end.
import { createServer } from "node:http";
import studentsHandler from "../api/students.js";
import photosHandler from "../api/photos.js";
import { vercelAdapter as vercel } from "./vercel-adapter.mjs";

const TOKEN = process.env.API_TOKEN;
if (!TOKEN) throw new Error("API_TOKEN not set (run with --env-file=.env.local)");
const TEST_ID = "9999";
// 1x1 PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const server = createServer((req, res) => {
  const path = new URL(req.url, "http://local").pathname;
  if (path === "/api/students") return vercel(studentsHandler)(req, res);
  if (path === "/api/photos") return vercel(photosHandler)(req, res);
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  if (!ok) failures++;
}
const auth = { Authorization: "Bearer " + TOKEN };
const json = { ...auth, "Content-Type": "application/json" };

try {
  // Auth
  let r = await fetch(`${base}/api/students`);
  check("API refuses requests without token", r.status === 401, `status ${r.status}`);
  r = await fetch(`${base}/api/students`, { headers: { Authorization: "Bearer wrong" } });
  check("API refuses a wrong token", r.status === 401, `status ${r.status}`);

  // Postgres: write, read, delete a test student
  const rec = {
    id: TEST_ID, admission: "999999", nameEn: "SELFTEST ROW", nameKh: "", sex: "Male",
    gradeLep: "T", gradeKep: "T", permission: "Walk", plate: "", parentName: "", parentPhone: "", allowed: true,
  };
  r = await fetch(`${base}/api/students`, { method: "POST", headers: json, body: JSON.stringify(rec) });
  check("Postgres: insert test student", r.status === 200, `status ${r.status}`);

  r = await fetch(`${base}/api/students`, { headers: auth });
  const list = await r.json();
  const row = list.find((s) => s.id === TEST_ID);
  check("Postgres: read it back", r.status === 200 && row && row.nameEn === "SELFTEST ROW", `rows in table: ${list.length}`);

  // Object storage: upload, get signed link, fetch bytes, delete
  r = await fetch(`${base}/api/photos`, { method: "POST", headers: json, body: JSON.stringify({ id: TEST_ID, dataUrl: PNG }) });
  check("Object storage: upload photo", r.status === 200, `status ${r.status}`);

  r = await fetch(`${base}/api/photos?id=${TEST_ID}`, { headers: auth, redirect: "manual" });
  const signed = r.headers.get("location");
  check("Object storage: signed link issued", r.status === 302 && !!signed, `status ${r.status}`);
  if (signed) {
    const img = await fetch(signed);
    const bytes = Buffer.from(await img.arrayBuffer());
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    check("Object storage: signed link returns the PNG", img.status === 200 && isPng, `status ${img.status}, ${bytes.length} bytes`);
  }

  r = await fetch(`${base}/api/photos`, { method: "POST", headers: json, body: JSON.stringify({ id: TEST_ID, dataUrl: "data:text/html;base64,PGI+" }) });
  check("Object storage: rejects non-image upload", r.status === 400, `status ${r.status}`);

  r = await fetch(`${base}/api/photos?id=${TEST_ID}`, { method: "DELETE", headers: auth });
  check("Object storage: delete photo", r.status === 200, `status ${r.status}`);
  if (signed) {
    const gone = await fetch(signed);
    check("Object storage: deleted photo is gone", gone.status === 404, `status ${gone.status}`);
  }

  // Cleanup the Postgres test row
  r = await fetch(`${base}/api/students?id=${TEST_ID}`, { method: "DELETE", headers: auth });
  check("Postgres: delete test student", r.status === 200, `status ${r.status}`);
  r = await fetch(`${base}/api/students`, { headers: auth });
  check("Postgres: test row removed", !(await r.json()).some((s) => s.id === TEST_ID));
} catch (err) {
  console.error("Self-test crashed:", err);
  failures++;
} finally {
  server.close();
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
