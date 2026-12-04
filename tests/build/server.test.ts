// The Node build's routing, tested against the real server: server.mjs over
// the built dist/, started on a free port with tests/build/upstream-stub.mjs
// preloaded in place of RAWG and WordPress, and a small photo index. Runs after
// `DEPLOY_TARGET=node npm run test:build`; skipped otherwise.
//
// The cases marked (regression) are the ones a plain adapter swap gets wrong
//; each fails against
// such a build (SITE_DIST / SITE_ENTRY in ./site.ts).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyIndex, saveIndex } from "../../services/lib/index.mjs";
import { LEGACY_REDIRECTS } from "../../src/lib/redirects.mjs";
import { SWITCH_MENU_PROJECT_URL } from "../../src/lib/switchMenuEmbed";
import { BUILT, DIST, ENTRY, ROOT, TARGET, redirectTargetExists, writeupPages } from "./site";

const RUN = BUILT && TARGET === "node";
const HOST = "liambsullivan.com";

// Credentials the server gets at start, never at build: the stub refuses
// any other, so a route that answers proves it read these at runtime.
const SECRETS = {
  RAWG_API_KEY: "runtime-rawg-4b2d",
};

type Reply = { status: number; headers: IncomingHttpHeaders; body: string };
type Call = { upstream: string; path?: string; expression?: string; authorized?: boolean };

let server: ChildProcess | undefined;
let port = 0;
let scratch = "";
let output = "";

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

/** One request, no redirect following, any Host header. */
function get(path: string, headers: Record<string, string> = {}, method = "GET") {
  return new Promise<Reply>((resolve, reject) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, path, method, headers: { host: HOST, ...headers } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** What the browser sends from behind Cloudflare: https, the real Host. */
const viaProxy = { "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.7" };

const calls = (): Call[] =>
  existsSync(join(scratch, "upstream.log"))
    ? readFileSync(join(scratch, "upstream.log"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];

const title = (html: string) => html.match(/<title>([^<]*)<\/title>/)?.[1];

/** 25 photos, more than the gallery's first page of 20, five of them in an album and five in its sub-album. */
function photoIndex() {
  const index = emptyIndex();
  const tags = ["music", "soccer", "featured", "_internal"];
  for (let i = 0; i < 25; i++) {
    const id = `stub-${String(i).padStart(2, "0")}`;
    const folder = i < 5 ? "Otakon 2026 7-31" : i < 10 ? "Otakon 2026 7-31/Day 1" : "_unsorted";
    index.photos[id] = { path: `${folder}/${id}.jpg`, kind: "photo", version: "abcdef123456", width: 3000, height: 2000, takenAt: null, fileTags: [tags[i % tags.length]], createdAt: "2026-08-01T00:00:00Z" };
  }
  index.folders = { "Otakon 2026 7-31": { link: "2026-otakon-2026", order: ["stub-04.jpg"] }, "Otakon 2026 7-31/Day 1": { link: "day-1", was: ["2026-day-1"] } };
  return index;
}

const TEST_SHA = "0123456789abcdef0123456789abcdef01234567";

beforeAll(async () => {
  if (!RUN) return;
  scratch = mkdtempSync(join(tmpdir(), "site-server-"));
  port = await freePort();
  await saveIndex(join(scratch, "index.json"), photoIndex());
  server = spawn(process.execPath, ["--import", join(ROOT, "tests/build/upstream-stub.mjs"), ENTRY], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOST: "127.0.0.1",
      PORT: String(port),
      PHOTO_INDEX_FILE: join(scratch, "index.json"),
      SITE_SHA: TEST_SHA,
      ...SECRETS,
      UPSTREAM_LOG: join(scratch, "upstream.log"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout!.on("data", (chunk) => (output += chunk));
  server.stderr!.on("data", (chunk) => (output += chunk));
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`server exited (${server.exitCode}):\n${output}`);
    try {
      // /healthz is server.mjs's; a build without it still has a 404 page.
      if ((await get("/healthz")).status > 0) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`server did not start:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}, 30_000);

afterAll(() => {
  server?.kill("SIGTERM");
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

describe.skipIf(!RUN)("Node server (server.mjs over dist/)", () => {
  it("answers the health check with the commit it serves", async () => {
    const res = await get("/healthz");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    // scripts/uptime.mjs compares this with main to catch a deploy that failed.
    expect(JSON.parse(res.body)).toEqual({ ok: true, sha: TEST_SHA });
    expect((await get("/healthz", {}, "HEAD")).status).toBe(200);
  });

  // Vercel did these at its edge; behind the proxy the server must.
  describe("canonical origin", () => {
    it("(regression) sends www to the apex in one 308, path and query kept, with HSTS", async () => {
      const res = await get("/photography?tag=film", { ...viaProxy, host: `www.${HOST}` });
      expect(res.status).toBe(308);
      expect(res.headers.location).toBe(`https://${HOST}/photography?tag=film`);
      expect(res.headers["strict-transport-security"]).toBe("max-age=63072000");
    });

    it("(regression) sends http to https, www straight to the apex", async () => {
      for (const host of [HOST, `www.${HOST}`]) {
        const res = await get("/writing/?x=1", { "x-forwarded-proto": "http", host });
        expect(res.status, host).toBe(308);
        expect(res.headers.location, host).toBe(`https://${HOST}/writing/?x=1`);
        expect(res.headers["strict-transport-security"], host).toBeUndefined();
      }
    });

    it("(regression) gives every https response Vercel's HSTS header", async () => {
      for (const path of ["/", "/other-work", "/switch-menu/", "/favicon/icon-light.svg", "/nope"]) {
        expect((await get(path, viaProxy)).headers["strict-transport-security"], path).toBe("max-age=63072000");
      }
    });

    it("leaves a request without X-Forwarded-Proto alone (the healthcheck, local probes)", async () => {
      const res = await get("/");
      expect(res.status).toBe(200);
      expect(res.headers["strict-transport-security"]).toBeUndefined();
    });
  });

  describe("legacy redirects", () => {
    for (const [from, to] of Object.entries(LEGACY_REDIRECTS)) {
      it(`301s ${from}, with or without a slash, to a page that exists`, async () => {
        for (const path of [from, `${from}/`]) {
          const res = await get(path);
          expect(res.status, path).toBe(301);
          expect(res.headers.location, path).toBe(to);
        }
        expect(redirectTargetExists(to), to).toBe(true);
      });
    }

    it("(regression) keeps the query string, as Vercel does", async () => {
      const res = await get("/other-work/?utm_source=old-link");
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe("/design?utm_source=old-link");
    });

    it("matches case-sensitively and only the exact path", async () => {
      expect((await get("/OTHER-WORK")).status).toBe(404);
      expect((await get("/other-work/extra")).status).toBe(404);
    });
  });

  describe("pages", () => {
    const pages = ["/", "/me/", "/career/", "/engineering/", "/design/", ...writeupPages().map((p) => `/${p.replace(/index\.html$/, "")}`)];
    for (const path of pages) {
      it(`serves ${path} with its canonical`, async () => {
        const res = await get(path);
        expect(res.status, path).toBe(200);
        expect(res.headers["content-type"]).toMatch(/^text\/html/);
        expect(title(res.body), path).toMatch(/Liam Sullivan/);
        expect(res.body).toContain(`<link rel="canonical" href="https://liambsullivan.com${path}"`);
      });
    }

    it("serves a prerendered page without its trailing slash too", async () => {
      const res = await get("/me");
      expect(res.status).toBe(200);
      expect(title(res.body)).toMatch(/Liam Sullivan/);
    });

    it("renders /writing with the Berlin feed", async () => {
      const res = await get("/writing/", viaProxy);
      expect(res.status).toBe(200);
      expect(res.body).toContain("Stub Berlin Post");
      expect(res.headers["cache-control"]).toBe("public, s-maxage=300, stale-while-revalidate=86400");
    });

    it("returns 404 with the 404 page for unknown paths and the dashboard", async () => {
      const notFound = readFileSync(join(DIST, "client/404.html"), "utf8");
      for (const path of ["/nope", "/dashboard", "/dashboard/", "/engineering/nope/"]) {
        const res = await get(path);
        expect(res.status, path).toBe(404);
        expect(title(res.body), path).toBe(title(notFound));
      }
    });

    it("serves sitemap.xml, robots.txt and the PDFs", async () => {
      const sitemap = await get("/sitemap.xml");
      expect(sitemap.status).toBe(200);
      expect(sitemap.headers["content-type"]).toMatch(/xml/);
      expect(sitemap.body).toContain("<loc>https://liambsullivan.com/photography/</loc>");
      const robots = await get("/robots.txt");
      expect(robots.body).toMatch(/Sitemap: https:\/\/liambsullivan\.com\/sitemap\.xml/);
      for (const pdf of ["/Resume.pdf", "/pitch-deck.pdf"]) {
        const res = await get(pdf);
        expect(res.status, pdf).toBe(200);
        expect(res.headers["content-type"], pdf).toBe("application/pdf");
      }
    });

    it("caches /_astro assets immutably", async () => {
      const asset = readdirSync(join(DIST, "client/_astro")).find((file) => file.endsWith(".css"))!;
      const res = await get(`/_astro/${asset}`);
      expect(res.status).toBe(200);
      expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    });
  });

  describe("photography and its JSON routes", () => {
    const FRESH = "private, no-cache";

    it("(regression) reads the photo index when it runs, not at build, and Cloudflare keeps none of it", async () => {
      const res = await get("/photography", viaProxy);
      expect(res.status, output).toBe(200);
      expect(title(res.body)).toBe("Photography - Liam Sullivan");
      expect(res.body).toContain("/img/upload/");
      expect(res.body).not.toContain("res.cloudinary.com");
      expect(res.headers["cache-control"]).toBe(FRESH);
      expect(calls().filter(({ upstream }) => upstream !== "wordpress")).toEqual([]);
      for (const path of ["pool", "tags", "search?expression=resource_type%3Aimage", "album?slug=2026-otakon-2026", "album?slug=nope"]) {
        expect([path, (await get(`/api/cloudinary/${path}`)).headers["cache-control"]]).toEqual([path, FRESH]);
      }
    });

    it("renders albums, sub-albums and tags at their addresses, with or without a slash", async () => {
      for (const [path, name] of [["/photography/2026-otakon-2026", "Otakon 2026"], ["/photography/2026-otakon-2026/day-1/", "Day 1"]]) {
        const res = await get(path, viaProxy);
        expect([path, res.status, title(res.body), res.headers["cache-control"]]).toEqual([path, 200, `${name} - Liam Sullivan`, FRESH]);
        expect(res.body).toContain(`property="og:url" content="https://liambsullivan.com${path.replace(/\/$/, "")}"`);
      }
      expect(title((await get("/photography?tag=music", viaProxy)).body)).toMatch(/^Music Photos - /);
    });

    it("redirects old album links, and opens the full gallery for a link to nothing", async () => {
      for (const [path, to] of [["/photography?album=2026-otakon-2026", "/photography/2026-otakon-2026"], ["/photography/?album=2026-otakon-2026&ref=x", "/photography/2026-otakon-2026?ref=x"], ["/photography/2026-day-1", "/photography/2026-otakon-2026/day-1"]]) {
        const res = await get(path, viaProxy);
        expect([path, res.status, res.headers.location, res.headers["cache-control"]]).toEqual([path, 301, to, FRESH]);
      }
      const gone = await get("/photography/nope/deeper", viaProxy);
      expect([gone.status, title(gone.body)]).toEqual([200, "Photography - Liam Sullivan"]);
    });

    it("answers the four routes with their JSON shapes", async () => {
      const search = await get("/api/cloudinary/search?expression=resource_type%3Aimage&max_results=5");
      expect(search.status).toBe(200);
      expect(JSON.parse(search.body).resources[0]).toEqual({ public_id: expect.any(String), secure_url: expect.stringContaining("/img/upload/v"), width: 3000, height: 2000 });
      expect(JSON.parse((await get("/api/cloudinary/tags")).body)).toEqual({ tags: ["music", "soccer"] });
      const pool = JSON.parse((await get("/api/cloudinary/pool?tag=music")).body);
      expect([Object.keys(pool), pool.resources.length]).toEqual([["resources"], 7]);
      const album = JSON.parse((await get("/api/cloudinary/album?slug=2026-otakon-2026")).body);
      expect(album.resources.map((r: { public_id: string }) => r.public_id)).toEqual(["stub-04", "stub-00", "stub-01", "stub-02", "stub-03"]);
      expect(album.album).toMatchObject({ path: "2026-otakon-2026", tiles: [{ path: "2026-otakon-2026/day-1", title: "Day 1" }] });
      expect((await get("/api/cloudinary/pool?tag=_internal")).status).toBe(403);
      expect((await get("/api/cloudinary/album?slug=nope")).status).toBe(404);
    });

    it("shows a change to the index without a restart", async () => {
      const index = photoIndex();
      index.folders["Otakon 2026 7-31"].date = "2020-01-02";
      await saveIndex(join(scratch, "index.json"), index);
      await new Promise((resolve) => setTimeout(resolve, 1100)); // the index is looked at once a second
      expect((await get("/photography", viaProxy)).body).toContain("Jan 2020 · 10 photos");
    });
  });

  describe("Switch menu", () => {
    const frame = {
      "content-security-policy": "frame-ancestors 'self'",
      "x-frame-options": "SAMEORIGIN",
      "referrer-policy": "same-origin",
    };

    it("(regression) sends the frame headers on the embed and its assets", async () => {
      const asset = readdirSync(join(DIST, "client/switch-menu/assets")).find((file) => file.endsWith(".js"))!;
      for (const path of ["/switch-menu/", "/switch-menu", `/switch-menu/assets/${asset}`]) {
        const res = await get(path);
        expect(res.status, path).toBe(200);
        expect(res.headers, path).toEqual(expect.objectContaining(frame));
      }
    });

    it("sends a direct visit to the write-up", async () => {
      // The document itself redirects when it isn't framed (as on Vercel).
      const res = await get("/switch-menu/");
      expect(res.body).toContain(`window.location.replace("${SWITCH_MENU_PROJECT_URL}")`);
    });

    it("(regression) lets the embed call the RAWG proxy from behind the proxy", async () => {
      const fromEmbed = { ...viaProxy, referer: `https://${HOST}/switch-menu/`, "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" };
      const res = await get("/api/rawg/platforms", fromEmbed);
      expect(res.status, res.body).toBe(200);
      expect(JSON.parse(res.body).results[0].name).toBe("Nintendo Switch");
      expect(res.headers["cache-control"]).toBe("private, max-age=300");
      expect(calls().filter((call) => call.upstream === "rawg").every((call) => call.authorized)).toBe(true);
    });

    it("(regression) strips the RAWG key from the paging links it passes on", async () => {
      const fromEmbed = { ...viaProxy, referer: `https://${HOST}/switch-menu/`, "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" };
      const res = await get("/api/rawg/games?search=zelda", fromEmbed);
      expect(res.status, res.body).toBe(200);
      expect(res.body).not.toContain(SECRETS.RAWG_API_KEY);
      const { next, previous } = JSON.parse(res.body);
      expect(new URL(next).searchParams.has("key")).toBe(false);
      expect(new URL(next).searchParams.get("search")).toBe("zelda");
      expect(new URL(next).searchParams.get("page")).toBe("2");
      expect(previous).toBe("https://api.rawg.io/api/games");
    });

    it("refuses the RAWG proxy without the embed's Referer, or from another host", async () => {
      expect((await get("/api/rawg/platforms", viaProxy)).status).toBe(403);
      const elsewhere = { ...viaProxy, referer: "https://evil.example/switch-menu/" };
      expect((await get("/api/rawg/platforms", elsewhere)).status).toBe(403);
      // An unlisted Host is not trusted, so it can't vouch for a matching Referer.
      const spoofed = { ...viaProxy, host: "evil.example", referer: "https://evil.example/switch-menu/" };
      expect((await get("/api/rawg/platforms", spoofed)).status).toBe(403);
    });
  });

  describe("secrets", () => {
    it("has none of the secrets in the build output", () => {
      const values = [...Object.values(SECRETS)];
      // A developer's own .env is what Astro would inline into the bundle.
      const env = join(ROOT, ".env");
      if (existsSync(env)) {
        for (const line of readFileSync(env, "utf8").split("\n")) {
          const [, key, value] = line.match(/^\s*(RAWG_API_KEY)\s*=\s*"?([^"\s]+)"?/) ?? [];
          if (key && value) values.push(value);
        }
      }
      const files = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
          const path = join(dir, name);
          return statSync(path).isDirectory() ? files(path) : [path];
        });
      for (const file of files(join(DIST, "server")).filter((f) => /\.m?js$/.test(f))) {
        const code = readFileSync(file, "utf8");
        for (const value of values) expect(code.includes(value), `${value.slice(0, 4)}… in ${file}`).toBe(false);
      }
    });
  });

  it("made no outbound request the stub doesn't know", () => {
    expect(calls().filter((call) => call.upstream === "refused")).toEqual([]);
  });

  it("exits with code 0 on SIGTERM even with an idle keep-alive connection", async () => {
    const exitPort = await freePort();
    const child = spawn(process.execPath, ["--import", join(ROOT, "tests/build/upstream-stub.mjs"), ENTRY], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOST: "127.0.0.1",
        PORT: String(exitPort),
        CLOUDINARY_CLOUD_NAME: "stub-cloud",
        SITE_SHA: TEST_SHA,
        ...SECRETS,
        UPSTREAM_LOG: join(scratch, "upstream-sigterm.log"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    try {
      const deadline = Date.now() + 20_000;
      for (;;) {
        try {
          const status = await new Promise<number>((resolve, reject) => {
            const req = httpRequest({ host: "127.0.0.1", port: exitPort, path: "/healthz", headers: { connection: "keep-alive" } }, (res) => {
              res.resume();
              res.on("end", () => resolve(res.statusCode ?? 0));
            });
            req.on("error", reject);
            req.end();
          });
          if (status === 200) break;
        } catch {}
        if (Date.now() > deadline) throw new Error("sigterm test server did not start");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      child.kill("SIGTERM");
      expect(await exited).toEqual({ code: 0, signal: null });
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  });
});
