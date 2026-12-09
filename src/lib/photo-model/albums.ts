// Albums, worked out from the photo index. Every
// folder in the photo library is an album; what its album.yaml says is in
// index.folders. No dependencies and no disk: the site imports this too.
//
//   index.folders  { <folder path>: { link, date, order, was, … } }
import { isLive } from "./index.ts";
import type { Photo, PhotoIndex } from "./index.ts";

export interface Album {
  folder: string;
  name: string;
  title: string;
  /** The album folder it's in, or null at the top. */
  parent: string | null;
  /** All sub-albums, in order. */
  children: Album[];
  /** Its own segment of the link, or null before it has one. */
  link: string | null;
  /** Photos in it and everything beneath it. */
  count: number;
  /** `YYYY-MM-DD`, or null when nothing in the album is dated. */
  date: string | null;
  year: number | null;
  /** Its own photos' ids, in order. */
  photos: string[];
  /** Shown sub-albums, in order. */
  subs: Album[];
  shown: boolean;
  /** Up to three ids, from its first shown sub-album when it has no photos. */
  cover: string[];
  /** The full link ("2026-otakon-2026/day-1"), or null while it or an album above it has no link. */
  path: string | null;
}

/** An album the site shows, at its link. */
export type ShownAlbum = Album & { shown: true; path: string };

export interface Albums {
  /** Every album, shown or not, by folder. */
  all: Map<string, Album>;
  /** The shown top-level albums, newest first. */
  top: ShownAlbum[];
  byPath: Map<string, ShownAlbum>;
  /** Old links; null where two albums had the same one. */
  was: Map<string, ShownAlbum | null>;
}

/** What buildAlbums reads from an index. */
export type AlbumSource = Pick<PhotoIndex, "photos"> & Partial<Pick<PhotoIndex, "folders" | "albums">>;

/** A folder with no sub-albums is shown from this many photos. */
export const MIN_ALBUM_PHOTOS = 5;

const NONE = /^[._]/;
const nfc = (text: string) => text.normalize("NFC");
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** The folder a path is in; "" for the library itself. */
export const dirName = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
export const isUnder = (path: string, folder: string) => path.startsWith(`${folder}/`);

/** Is this folder an album? Not the library itself, and nothing in a `_` or `.` folder (or one no object can have as a key). */
export const isAlbumFolder = (folder: string) => folder !== "" && !(folder in {}) && !folder.split("/").some((name) => NONE.test(name));

/** The album folder a photo is in, or null (the root, or any `_` or `.` folder). */
export function albumOf(path: string): string | null {
  const folder = dirName(path);
  return isAlbumFolder(folder) ? folder : null;
}

/** "Bigelow Bash 4-11" → { title: "Bigelow Bash", month: 4, day: 11, suffix: " 4-11" } */
export function parseFolder(name: string): { title: string; month: number | null; day: number | null; suffix: string } {
  const m = /^(.*\S)(\s+(\d{1,2})-(\d{1,2}))$/.exec(name);
  const month = Number(m?.[3]);
  const day = Number(m?.[4]);
  return m && month >= 1 && month <= 12 && day >= 1 && day <= 31
    ? { title: m[1]!, month, day, suffix: m[2]! }
    : { title: name, month: null, day: null, suffix: "" };
}

// As cms-dashboard's shared/utils/content.ts.
export const slugify = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");

type Entry = [id: string, photo: Photo];

/** By capture time, then file name; photos without a time last. */
const byCapture = ([, a]: Entry, [, b]: Entry) =>
  (a.takenAt ?? "9999").localeCompare(b.takenAt ?? "9999") || baseName(a.path).localeCompare(baseName(b.path), "en", { numeric: true });

/** `items` with the ones `order` names first, in its order; the rest keep theirs. */
function ordered<T>(items: T[], order: string[] | undefined, nameOf: (item: T) => string): T[] {
  if (!order?.length) return items;
  const at = new Map(order.map((name, i) => [nfc(name), i] as const).reverse());
  const rank = (item: T) => at.get(nfc(nameOf(item))) ?? Infinity;
  return items.toSorted((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

type Dated = Pick<Album, "date" | "year" | "title" | "folder">;
const sortDate = ({ date, year }: Dated) => date ?? `${year ?? "0000"}-01-01`;
/** Newest first; an undated album counts as January 1st of its year. */
export const newestFirst = (a: Dated, b: Dated) => sortDate(b).localeCompare(sortDate(a)) || a.title.localeCompare(b.title) || a.folder.localeCompare(b.folder);

const earliest = (values: (string | null | undefined)[]) =>
  values.filter((value): value is string => Boolean(value)).reduce<string | undefined>((a, b) => (a && a < b ? a : b), undefined);
const pad = (n: number | null) => String(n).padStart(2, "0");

/** What buildAlbums needs while it works on an album, and drops after. */
interface Working {
  own: Entry[];
  month: number | null;
  day: number | null;
  taken?: string;
  arrived?: string;
}

/** Shown, at a link. */
export const isShown = (album: Album): album is ShownAlbum => album.shown && album.path !== null;

/**
 * Every album in the index, shown or not. `top`, `byPath` and `was` (old
 * links) hold shown albums only.
 */
export function buildAlbums(index: AlbumSource): Albums {
  const records = index.folders ?? {};
  // Until the one-time copy has run, an old album's address is in the index only.
  const legacy = new Map(Object.entries(index.albums ?? {}).map(([slug, { folder }]) => [folder, slug]));
  const all = new Map<string, Album>();
  const working = new Map<Album, Working>();
  const add = (folder: string) => {
    for (let path = folder; path && !all.has(path); path = dirName(path)) {
      const { title, month, day } = parseFolder(baseName(path));
      const album: Album = {
        folder: path,
        name: baseName(path),
        title,
        parent: dirName(path) || null,
        children: [],
        link: null,
        count: 0,
        date: null,
        year: null,
        photos: [],
        subs: [],
        shown: false,
        cover: [],
        path: null,
      };
      all.set(path, album);
      working.set(album, { own: [], month, day });
    }
  };
  const workOf = (album: Album) => working.get(album)!;
  for (const folder of Object.keys(records)) if (isAlbumFolder(folder)) add(folder);
  for (const entry of Object.entries(index.photos)) {
    const photo = entry[1];
    const folder = photo.kind === "photo" && isLive(photo) ? albumOf(photo.path) : null;
    if (folder === null) continue;
    add(folder);
    workOf(all.get(folder)!).own.push(entry);
  }
  // Deepest first, so an album's sub-albums are done before it.
  const deepestFirst = [...all.values()].sort((a, b) => b.folder.split("/").length - a.folder.split("/").length);
  for (const album of deepestFirst) {
    const record = records[album.folder] ?? {};
    const work = workOf(album);
    if (album.parent) all.get(album.parent)!.children.push(album);
    album.link = record.link ?? legacy.get(album.folder) ?? null;
    album.count = work.own.length + album.children.reduce((sum, child) => sum + child.count, 0);
    work.taken = earliest([...work.own.map(([, photo]) => photo.takenAt), ...album.children.map((child) => workOf(child).taken)]);
    work.arrived = earliest([...work.own.map(([, photo]) => photo.createdAt), ...album.children.map((child) => workOf(child).arrived)]);
    const { month, day, taken, arrived } = work;
    album.date = record.date ?? taken?.slice(0, 10) ?? (month && arrived ? `${arrived.slice(0, 4)}-${pad(month)}-${pad(day)}` : null);
    album.year = Number((album.date ?? arrived)?.slice(0, 4)) || null;
    album.photos = ordered(work.own.toSorted(byCapture), record.order, ([, photo]) => baseName(photo.path)).map(([id]) => id);
    album.children = ordered(album.children.sort(newestFirst), record.order, ({ name }) => name);
    album.subs = album.children.filter(({ shown }) => shown);
    album.shown = album.children.length ? album.photos.length > 0 || album.subs.length > 0 : album.photos.length >= MIN_ALBUM_PHOTOS;
    album.cover = album.photos.length ? album.photos.slice(0, 3) : (album.subs[0]?.cover ?? []);
  }
  const byPath = new Map<string, ShownAlbum>();
  const was = new Map<string, ShownAlbum | null>();
  for (const album of deepestFirst.reverse()) {
    const parent = album.parent ? all.get(album.parent) : null;
    album.path = album.link && (!parent || parent.path) ? joinPath(parent?.path ?? "", album.link) : null;
    if (!isShown(album)) continue;
    if (!byPath.has(album.path)) byPath.set(album.path, album);
    for (const old of new Set(records[album.folder]?.was)) was.set(old, was.has(old) ? null : album);
  }
  const top = [...all.values()].filter((album): album is ShownAlbum => !album.parent && isShown(album)).sort(newestFirst);
  return { all, top, byPath, was };
}

/** The shown album a link means today: a current link, else an old one, else one whose parent moved. Null for nothing shown. */
export function resolveLink(albums: Albums, link: string, depth = 0): ShownAlbum | null {
  const found = albums.byPath.get(link) ?? albums.was.get(link);
  if (found || depth > 8) return found ?? null;
  for (let at = link.lastIndexOf("/"); at > 0; at = link.lastIndexOf("/", at - 1)) {
    const prefix = link.slice(0, at);
    if (albums.byPath.has(prefix)) return null;
    const parent = albums.was.get(prefix);
    if (parent) return resolveLink(albums, parent.path + link.slice(at), depth + 1);
  }
  return null;
}

/**
 * The albums from the top down to this one. Above a shown album every album
 * is shown (it has a shown sub-album) and has a path (the album's path needs
 * its parent's), so they're the same kind as `album`.
 */
export function ancestry<A extends Album>(albums: Albums, album: A): A[] {
  const chain: A[] = [];
  for (let at: Album | null | undefined = album; at; at = at.parent ? albums.all.get(at.parent) : null) chain.unshift(at as A);
  return chain;
}

/** A new album's own link segment; `taken` are its siblings'. */
export function linkFor({ parent, title, year, date }: Pick<Album, "parent" | "title" | "year" | "date">, taken: Set<string>): string {
  const name = slugify(title) || "album";
  const base = parent ? name : `${year}-${name}${date ? `-${date.slice(5, 7)}${date.slice(8, 10)}` : ""}`;
  let link = base;
  for (let n = 2; taken.has(link); n++) link = `${base}-${n}`;
  return link;
}

/**
 * Gives every shown album without a link one, kept for good in its record.
 * Returns the folders that got one. Changes `index.folders`.
 */
export function assignLinks(index: AlbumSource & Pick<PhotoIndex, "folders">): string[] {
  const albums = buildAlbums(index);
  const given: string[] = [];
  for (const album of albums.all.values()) {
    if (!album.shown || album.link) continue;
    const taken = new Set<string>();
    for (const other of albums.all.values()) if (other.parent === album.parent && other.link) taken.add(other.link);
    album.link = linkFor(album, taken);
    (index.folders[album.folder] ??= {}).link = album.link;
    given.push(album.folder);
  }
  return given;
}
