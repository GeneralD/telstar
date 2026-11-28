// Zero-dependency job listener inside the container. The DO POSTs a job to
// /job; the listener spawns `devin -p` and reports terminal status back via
// POST /done (contract: docs/specs/relay.md). Real job wiring lands in the
// edge epic — skeleton serves /health only.
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8080);

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    json(res, 200, { ok: true });
    return;
  }
  if (req.method === "POST" && req.url === "/job") {
    json(res, 501, { error: "job pipeline not implemented" });
    return;
  }
  json(res, 404, { error: "not found" });
}).listen(port);
