// Berlin (study abroad) posts: server fetch, never a build-time loader or a
// client useEffect. Mapped to ArticleCard fields.

import { isArrayOf, isNumber, isRecord, isString } from "./jsonShape";
import { cached } from "./originCache";

const ENDPOINT =
  "https://public-api.wordpress.com/rest/v1.1/sites/pittbusinesstotheworld.com/posts/?tag=liam-sullivan&fields=ID,title,date,URL,featured_image&number=20";

export type BerlinPost = {
  id: number;
  title: string;
  date: Date;
  href: string;
  image?: string;
};

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#039;": "'",
  "&#8217;": "’",
  "&#8216;": "‘",
  "&#8220;": "“",
  "&#8221;": "”",
  "&#8211;": "–",
  "&#8212;": "—",
  "&#8230;": "…",
  "&nbsp;": " ",
};

export const stripHtml = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&[#\w]+;/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();

/** Photon (i0.wp.com) crop to the ArticleCard media box. */
const photon = (url: string, width = 720, height = 384) => {
  try {
    const u = new URL(url);
    u.searchParams.delete("fit");
    u.searchParams.set("resize", `${width},${height}`);
    u.searchParams.set("ssl", "1");
    return u.toString();
  } catch {
    return url;
  }
};

type WordPressPost = { ID: number; title: string; date: string; URL: string; featured_image?: string | null };
const isWordPressPost = (value: unknown): value is WordPressPost =>
  isRecord(value) &&
  isNumber(value.ID) &&
  isString(value.title) &&
  isString(value.date) &&
  isString(value.URL) &&
  (value.featured_image == null || isString(value.featured_image));

/** The feed, or null when WordPress is down (so the cache keeps the last good one). */
async function fetchBerlinPosts(): Promise<BerlinPost[] | null> {
  try {
    const response = await fetch(ENDPOINT, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    const posts = isRecord(data) ? (data.posts ?? []) : null;
    // A feed that changed shape counts as down, so the cache keeps the last good one.
    if (!isArrayOf(posts, isWordPressPost)) return null;
    return posts.map((post) => ({
      id: post.ID,
      title: stripHtml(post.title),
      date: new Date(post.date),
      href: post.URL,
      image: post.featured_image ? photon(post.featured_image) : undefined,
    }));
  } catch {
    return null;
  }
}

const cachedBerlinPosts = cached(fetchBerlinPosts, { key: () => "", keep: (posts) => posts !== null });

/** Posts for /writing, cached at the origin (lib/originCache); empty while WordPress is down. */
export async function getBerlinPosts(): Promise<BerlinPost[]> {
  return (await cachedBerlinPosts()) ?? [];
}
