// The maintenance Worker in front of the site (workers/maintenance), with the
// origin stubbed: what a visitor gets when the tunnel or the container is down.
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../workers/maintenance/src/index";
import page from "../../workers/maintenance/src/page";

const URL = "https://liambsullivan.com/me/";
const BROWSER = { Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Sec-Fetch-Dest": "document" };

const run = async (origin: Response | Error, init: RequestInit = { headers: BROWSER }) => {
  const upstream = vi.fn(async () => {
    if (origin instanceof Error) throw origin;
    return origin;
  });
  vi.stubGlobal("fetch", upstream);
  const ctx = { passThroughOnException: vi.fn() };
  const response = await worker.fetch(new Request(URL, init), undefined, ctx);
  return { response, upstream, ctx };
};

afterEach(() => vi.unstubAllGlobals());

describe("maintenance Worker", () => {
  it("passes a working site through untouched", async () => {
    const origin = new Response("<h1>me</h1>", { status: 200, headers: { "Content-Type": "text/html" } });
    const { response, upstream, ctx } = await run(origin);
    expect(response).toBe(origin);
    expect(upstream).toHaveBeenCalledOnce();
    expect(ctx.passThroughOnException).toHaveBeenCalled();
  });

  it("passes the site's own 404 through", async () => {
    const origin = new Response("Uh oh...", { status: 404, headers: { "Content-Type": "text/html" } });
    expect((await run(origin)).response).toBe(origin);
  });

  for (const status of [530, 502, 504, 522, 524]) {
    it(`serves the maintenance page for a ${status} from Cloudflare`, async () => {
      const { response } = await run(new Response("error code: 1033", { status, headers: { "Content-Type": "text/html" } }));
      expect(response.status).toBe(503);
      expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("Retry-After")).toBe("120");
      expect(await response.text()).toBe(page);
    });
  }

  it("serves it when the origin can't be fetched at all", async () => {
    expect((await run(new Error("network"))).response.status).toBe(503);
  });

  it("answers a HEAD with the status and no body", async () => {
    const { response } = await run(new Response(null, { status: 530 }), { method: "HEAD", headers: BROWSER });
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("");
  });

  it("leaves the site's own JSON 502s alone", async () => {
    const origin = new Response('{"detail":"RAWG request unavailable"}', {
      status: 502,
      headers: { "Content-Type": "application/json" },
    });
    expect((await run(origin)).response).toBe(origin);
  });

  it("leaves assets, API calls, uptime checks and form posts alone", async () => {
    const down = () => new Response("error code: 1033", { status: 530 });
    for (const init of [
      { headers: { Accept: "*/*" } },
      { headers: { Accept: "application/json" } },
      { method: "POST", headers: BROWSER },
    ]) {
      const origin = down();
      expect((await run(origin, init)).response).toBe(origin);
    }
  });

  it("treats a navigation without an Accept header as a page view", async () => {
    const { response } = await run(new Response(null, { status: 530 }), { headers: { "Sec-Fetch-Dest": "document" } });
    expect(response.status).toBe(503);
  });
});

// Skipped until scripts/maintenance-page.mjs has written the real page.
describe.skipIf(!page.includes("maintenance-title"))("maintenance page (generated)", () => {
  it("is the maintenance page, unindexed", () => {
    expect(page).toContain("Coming back soon!");
    expect(page).toContain('content="noindex, nofollow"');
  });

  it("loads nothing from the site it stands in for", () => {
    expect(page).not.toMatch(/<link rel="stylesheet"/);
    expect(page).not.toMatch(/(?:src|href)="\/(?:_astro|favicon|ui)\//);
    expect(page).toContain("data:font/woff2;base64,");
  });
});
