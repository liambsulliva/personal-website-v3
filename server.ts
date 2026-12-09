// Production server for the site.
// Plain node:http around Astro's standalone handler, which serves dist/client,
// renders the SSR routes and falls back to 404.html. In front of it, in order:
//
//   GET /healthz         200 {ok, sha}: the health check, with the commit it serves
//   http:// or www.      308 to https://liambsullivan.com, path and query kept;
//                        every https response carries the HSTS header
//   legacy v2 URLs       301 with the query string, slash or not (src/lib/redirects.ts)
//
// The scheme comes from X-Forwarded-Proto, which the proxy in front sets. A
// request without it (a local health check) is neither redirected nor given HSTS.
//
// Env: PORT (4321), HOST (0.0.0.0), SITE_SHA (the commit being served), and
// the secrets astro.config.mjs declares.
//
// Node runs this file as it is, so it uses only syntax Node can strip.
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { legacyRedirect } from "./src/lib/redirects.ts";

// The commit this server was built from, so a check from outside can tell a
// deploy that never happened from one still building.
const HEALTH = `${JSON.stringify({ ok: true, sha: process.env.SITE_SHA || "unknown" })}\n`;

const APEX = "liambsullivan.com";
// Two years, no includeSubDomains (other subdomains live elsewhere).
const HSTS = "max-age=63072000";

// The entry would start its own server on import in standalone mode.
process.env.ASTRO_NODE_AUTOSTART = "disabled";
// Named through a variable: the build writes it, so it isn't there to type-check.
const ENTRY = "./dist/server/entry.mjs";
const { handler: astro } = (await import(ENTRY)) as { handler: (req: IncomingMessage, res: ServerResponse) => void };

const server = createServer((req, res) => {
  const url = req.url ?? "/";
  const path = url.split(/[?#]/, 1)[0];

  if (path === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : HEALTH);
    return;
  }

  const proto = String(req.headers["x-forwarded-proto"] ?? "").split(",", 1)[0]!.trim();
  const host = String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
  if (proto === "http" || host === `www.${APEX}`) {
    // One hop to the canonical origin; 308 keeps a POST a POST.
    const headers: Record<string, string> = { Location: `https://${host === `www.${APEX}` || !host ? APEX : host}${url}` };
    if (proto === "https") headers["Strict-Transport-Security"] = HSTS;
    res.writeHead(308, headers);
    res.end();
    return;
  }
  if (proto === "https") res.setHeader("Strict-Transport-Security", HSTS);

  const location = legacyRedirect(url);
  if (location) {
    // Revalidated every time, so a changed target is never stuck in a cache.
    res.writeHead(301, { Location: location, "Cache-Control": "public, max-age=0, must-revalidate" });
    res.end();
    return;
  }

  astro(req, res);
});

// The proxy keeps idle origin connections for 90 s. Node's 5 s default
// would close them under it, and a request sent on a closing socket is a 502.
server.keepAliveTimeout = 95_000;
server.headersTimeout = 96_000;

const port = Number(process.env.PORT || 4321);
const host = process.env.HOST || "0.0.0.0";
server.listen(port, host, () => {
  console.log(`[server] listening on http://${host}:${port}`);
});

// On SIGTERM, finish in-flight requests, then exit 0 before the stop timeout
// sends SIGKILL.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 8_000).unref();
  });
}
