// Builds one self-contained page: dist/index.html with the CSS and all scripts inline.
// One file means one request on load, so the app starts faster.
// The source files stay separate for development (npm start serves them as before).
// data/students.js is never included: it holds student records and is not deployed.
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist");
const read = (file) => readFileSync(join(root, file), "utf8");

let html = read("index.html");

html = html.replace(/<link rel="stylesheet" href="styles\.css(?:\?v=\d+)?">/, () => "<style>\n" + read("styles.css") + "\n</style>");

html = html.replace(/<script src="([^"?]+)(?:\?v=\d+)?"><\/script>/g, (tag, src) => {
  if (src === "data/students.js") return "<!-- student records are not part of the built page -->";
  const code = read(src);
  if (/<\/script/i.test(code)) throw new Error(src + " contains a closing script tag and cannot be inlined");
  return "<script>\n" + code + "\n</script>";
});

if (/<link rel="stylesheet"|<script src=/.test(html)) throw new Error("some files were not inlined");

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "index.html"), html);
if (existsSync(join(root, "assets"))) cpSync(join(root, "assets"), join(out, "assets"), { recursive: true });
console.log("Built dist/index.html (" + Math.round(Buffer.byteLength(html) / 1024) + " KB, one page).");
