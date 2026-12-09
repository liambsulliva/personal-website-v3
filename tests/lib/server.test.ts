import { afterEach, describe, expect, it, vi } from "vitest";
import { getBerlinPosts } from "../../src/lib/berlin";
import { clearOriginCache } from "../../src/lib/originCache";
import { publicTags } from "../../src/lib/photoSearch";
import { PRE_PAINT_STATE } from "../../integrations/criticalCss.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  clearOriginCache();
});

describe("publicTags (photography chip row)", () => {
  it("drops the editorial flag and internal underscore tags, dedupes and sorts", () => {
    expect(
      publicTags([
        "soccer",
        "featured",
        "_draft",
        "music",
        "soccer",
        "_hidden",
      ]),
    ).toEqual(["music", "soccer"]);
  });
});

describe("getBerlinPosts", () => {
  it("maps WordPress posts to ArticleCard fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          posts: [
            {
              ID: 7,
              title: "Week one &amp; <b>Berlin</b>",
              date: "2024-06-01T10:00:00+00:00",
              URL: "https://example.com/week-one",
              featured_image:
                "https://i0.wp.com/example.com/a.jpg?fit=1200%2C800",
            },
          ],
        }),
      ),
    );
    const [post] = await getBerlinPosts();
    expect(post).toMatchObject({
      id: 7,
      title: "Week one & Berlin",
      href: "https://example.com/week-one",
    });
    expect(post!.image).toContain("resize=720%2C384");
    expect(post!.image).not.toContain("fit=");
  });

  it("degrades to an empty section when WordPress is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 503 })),
    );
    expect(await getBerlinPosts()).toEqual([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    expect(await getBerlinPosts()).toEqual([]);
  });

  it("treats a feed that changed shape as down", async () => {
    for (const body of [{ posts: "none" }, { posts: [{ ID: "7", title: "One", date: "2024-06-01", URL: "https://example.com/1" }] }, ["not", "a", "feed"]]) {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
      expect(await getBerlinPosts()).toEqual([]);
    }
  });

  it("keeps serving the last good feed while WordPress is down", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const posts = { posts: [{ ID: 1, title: "One", date: "2024-06-01T10:00:00+00:00", URL: "https://example.com/1" }] };
      const fetch = vi.fn(async () => Response.json(posts));
      vi.stubGlobal("fetch", fetch);
      expect(await getBerlinPosts()).toHaveLength(1);
      expect(await getBerlinPosts()).toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(301_000);
      const down = vi.fn(async () => new Response("nope", { status: 503 }));
      vi.stubGlobal("fetch", down);
      expect(await getBerlinPosts()).toHaveLength(1);
      await vi.waitFor(() => expect(down).toHaveBeenCalledTimes(1));
      expect(await getBerlinPosts()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("PRE_PAINT_STATE (critical CSS allowlist)", () => {
  it("keeps rules for state set before the deferred stylesheet arrives", () => {
    for (const selector of [
      ":root.dark",
      ".dark\\:text-fg:where(.dark,.dark *)",
      ":root.js .cld>img:not([data-loaded])",
      "html.typing .hero__link",
      ":root[data-reduced-motion] *",
      ':root[data-theme="system"] .theme-glyph',
      "[data-pop][data-shown]",
      '.toc-link[aria-current="true"]',
    ]) {
      expect(PRE_PAINT_STATE.test(selector), selector).toBe(true);
    }
  });

  it("leaves look-alike selectors to Beasties", () => {
    for (const selector of [".darken", ".typings", ".json", "[data-themes]", "[data-loaded]"]) {
      expect(PRE_PAINT_STATE.test(selector), selector).toBe(false);
    }
  });
});
