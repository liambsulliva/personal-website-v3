// Preloaded into the built server by tests/build/server.test.ts
// (`node --import ./tests/build/upstream-stub.ts server.ts`): answers the
// WordPress calls the SSR routes make, and appends one JSON line per call to
// $UPSTREAM_LOG. Any other outbound request is refused, so the run never
// touches the network.
import { appendFileSync } from "node:fs";

const LOG = process.env.UPSTREAM_LOG;

const log = (entry: Record<string, string>) => {
  if (LOG) appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
};

function wordpress(url: URL) {
  log({ upstream: "wordpress", path: url.pathname });
  return Response.json({
    posts: [
      { ID: 1, title: "Stub Berlin Post", date: "2024-06-01T10:00:00+00:00", URL: "https://pbtw.example/one", featured_image: "" },
    ],
  });
}

globalThis.fetch = async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "public-api.wordpress.com") return wordpress(url);
  log({ upstream: "refused", url: url.href });
  throw new TypeError(`upstream-stub: refused ${url.href}`);
};
