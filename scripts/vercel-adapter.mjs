// Adapts a Vercel-style handler (req.body, req.query, res.status().json(), res.redirect())
// to Node's plain http server, so the same api/*.js files run locally.
export function vercelAdapter(handler) {
  return async (req, res) => {
    const url = new URL(req.url, "http://local");
    req.query = Object.fromEntries(url.searchParams);
    let text = "";
    for await (const chunk of req) text += chunk;
    req.body = text && (req.headers["content-type"] || "").includes("json") ? JSON.parse(text) : undefined;
    res.status = (code) => ((res.statusCode = code), res);
    res.json = (obj) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(obj));
    };
    res.redirect = (code, to) => {
      res.statusCode = code;
      res.setHeader("Location", to);
      res.end();
    };
    return handler(req, res);
  };
}
