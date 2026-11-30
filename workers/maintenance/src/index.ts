import page from "./page";

/**
 * Cloudflare's answers when the site can't be reached: 530 is error 1033 (no
 * healthy cloudflared, the tunnel is down), 502 is cloudflared up with
 * site:4321 gone (a deploy recreating it, or the container stopped), and
 * 504 and 520-524 are the timeouts and connection failures.
 */
export const ORIGIN_DOWN = new Set([502, 504, 520, 521, 522, 523, 524, 530]);

/** A browser loading a page, not an asset, an API call or a script polling /healthz. */
export const isPageView = (request: Request) =>
  (request.method === "GET" || request.method === "HEAD") &&
  (request.headers.get("Sec-Fetch-Dest") === "document" || (request.headers.get("Accept") ?? "").includes("text/html"));

/** The site's own 502s are JSON from its APIs; Cloudflare's error pages are HTML or empty. */
const isOriginDown = (response: Response) =>
  ORIGIN_DOWN.has(response.status) && !(response.headers.get("Content-Type") ?? "").includes("json");

export const maintenance = (request: Request) =>
  new Response(request.method === "HEAD" ? null : page, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "120",
      "X-Robots-Tag": "noindex",
    },
  });

interface Context {
  passThroughOnException(): void;
}

export default {
  async fetch(request: Request, _env: unknown, ctx: Context): Promise<Response> {
    // A bug in here must never be what takes the site down.
    ctx.passThroughOnException();
    if (!isPageView(request)) return fetch(request);
    let response: Response;
    try {
      response = await fetch(request);
    } catch {
      return maintenance(request);
    }
    return isOriginDown(response) ? maintenance(request) : response;
  },
};
