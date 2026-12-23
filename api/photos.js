import { authorized } from "../lib/auth.js";
import { putPhotoDataUrl, photoUrl, deletePhoto } from "../lib/storage.js";

// /api/photos?id=0001
//   POST   body {id, dataUrl}  -> store the photo
//   GET    ?id=                -> redirect to a short-lived signed link
//   DELETE ?id=                -> remove the photo
export default async function handler(req, res) {
  if (!(await authorized(req))) return res.status(401).json({ error: "Not authorized" });
  try {
    if (req.method === "POST") {
      const id = String(req.body?.id || "").trim();
      if (!/^\d{1,4}$/.test(id)) return res.status(400).json({ error: "Invalid ID" });
      const key = id.padStart(4, "0");
      await putPhotoDataUrl(key, req.body?.dataUrl);
      return res.status(200).json({ ok: true, id: key });
    }

    if (req.method === "GET") {
      const id = String(req.query.id || "").trim();
      if (!/^\d{1,4}$/.test(id)) return res.status(400).json({ error: "Invalid ID" });
      const url = await photoUrl(id.padStart(4, "0"));
      res.setHeader("Cache-Control", "no-store");
      return res.redirect(302, url);
    }

    if (req.method === "DELETE") {
      const id = String(req.query.id || "").trim();
      if (!/^\d{1,4}$/.test(id)) return res.status(400).json({ error: "Invalid ID" });
      await deletePhoto(id.padStart(4, "0"));
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  } catch (err) {
    console.error(err);
    const message = err.message && err.message.startsWith("Photo") ? err.message : "Storage error";
    return res.status(err.message && err.message.startsWith("Photo") ? 400 : 500).json({ error: message });
  }
}
