// The photo index: one JSON file, written only by the `photos` service and
// replaced atomically, so any reader sees a whole version. Read by `img` and
// the site. Node runs this file as it is in the photo services, so it uses
// only syntax Node can strip.
import { readFileSync, statSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface Photo {
  kind: "photo" | "site";
  /** Relative to the library, "/" separated. */
  path: string;
  /** "size:mtimeMs", to skip unchanged files. */
  sig?: string;
  /** sha256 of the file. */
  hash?: string;
  /** The first 12 of the hash, the URL's v. */
  version: string;
  /** After EXIF orientation. */
  width: number;
  height: number;
  bytes?: number;
  format?: string;
  /** "YYYY-MM-DDTHH:MM:SS", camera time, or null. */
  takenAt?: string | null;
  createdAt: string;
  /** Keywords in the file. */
  fileTags?: string[];
  /** From the dashboard; they win over the file's. */
  tagEdits?: Record<string, boolean>;
  alt?: string;
  /** Scans in a row it was missing from. */
  missing?: number;
  /** ISO, once unpublished. */
  goneAt?: string;
}

/** What a folder's album.yaml says (link, date, order, was), and how the file stands. */
export interface Folder {
  link?: string;
  date?: string;
  order?: string[];
  was?: string[];
  /** "size:mtimeMs" of album.yaml. */
  sig?: string;
  /** The folder's inode. */
  ino?: number;
  /** Why the file can't be used; the values are then its last good ones. */
  broken?: string;
  /** The file has yet to be written: every field, or (true) only link and was. */
  unsaved?: true | "all";
}

/** From before folders had an album.yaml: only read for an old album's address until the one-time copy has run, and by a rollback. */
export interface LegacyAlbum {
  folder: string;
  known?: unknown;
}

export interface PhotoIndex {
  indexVersion: number;
  /** By id: the old Cloudinary public_id, or 20 random characters. */
  photos: Record<string, Photo>;
  /** Every album folder (albums.ts), by its path. */
  folders: Record<string, Folder>;
  /** By slug. */
  albums: Record<string, LegacyAlbum>;
}

export const INDEX_VERSION = 1;
/** Same rule as cms-dashboard: a tag outside it couldn't be filtered on /photography. */
export const TAG_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export const emptyIndex = (): PhotoIndex => ({ indexVersion: INDEX_VERSION, photos: {}, folders: {}, albums: {} });

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The index's shape, with every photo and folder an object. Their fields go
 * unchecked: the `photos` service writes them, and a check that disagreed
 * with it would take every photo down.
 */
function isIndex(value: unknown): value is Omit<PhotoIndex, "folders"> & Partial<Pick<PhotoIndex, "folders">> {
  const isObjects = (part: unknown) => isObject(part) && Object.values(part).every(isObject);
  return isObject(value) && value.indexVersion === INDEX_VERSION && isObjects(value.photos) && isObject(value.albums) && (value.folders == null || isObjects(value.folders));
}

export function parseIndex(text: string): PhotoIndex {
  const index: unknown = JSON.parse(text);
  if (!isIndex(index)) throw new Error("not a photo index this version understands");
  return { ...index, folders: index.folders ?? {} };
}

const isMissingFile = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** The index at `file`, or null when there is none. A damaged one throws: starting empty would re-id every photo. */
export function loadIndex(file: string): PhotoIndex | null {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
  return parseIndex(text);
}

export async function writeAtomic(file: string, data: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, data);
  await rename(temp, file);
}

export const saveIndex = (file: string, index: PhotoIndex) => writeAtomic(file, `${JSON.stringify(index)}\n`);

/** Re-reads `file` when it changes, checking at most once a second. Keeps the last good one if a read fails. */
export function indexReader(file: string, { everyMs = 1000, now = Date.now }: { everyMs?: number; now?: () => number } = {}): () => PhotoIndex | null {
  let index: PhotoIndex | null = null;
  let stamp = "";
  let checked = -Infinity;
  return () => {
    if (now() - checked < everyMs) return index;
    checked = now();
    try {
      const { mtimeMs, size, ino } = statSync(file);
      const next = `${mtimeMs}:${size}:${ino}`;
      if (next !== stamp) {
        index = parseIndex(readFileSync(file, "utf8"));
        stamp = next;
      }
    } catch (error) {
      if (!isMissingFile(error)) console.error("[index]", (error as Error).message);
    }
    return index;
  };
}

export const isLive = (photo: Pick<Photo, "goneAt"> | null | undefined): boolean => Boolean(photo) && !photo?.goneAt;

/** A photo's tags: the file's keywords, with the dashboard's edits on top. */
export function tagsOf(photo: Pick<Photo, "fileTags" | "tagEdits">): string[] {
  const tags = new Set(photo.fileTags ?? []);
  for (const [tag, on] of Object.entries(photo.tagEdits ?? {})) on ? tags.add(tag) : tags.delete(tag);
  return [...tags].sort();
}
