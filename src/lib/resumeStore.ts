// The resume PDF as /api/resume.pdf serves it. FlowCV takes about 6 s to make
// the PDF and has no documented API, so the last good copy is kept with no
// expiry and served while FlowCV is slow or down:
//
// - a copy is fresh for FRESH_MS, then served as is while one background
//   fetch replaces it, so only a cold start waits on FlowCV;
// - a failed fetch keeps the last good copy, and the next try waits RETRY_MS;
// - with a cache directory (RESUME_CACHE_DIR, a writable volume), each good
//   copy is written there and read back after a restart.
//
// null means no copy at all, ever: the route then sends the build's copy.

import { join } from "node:path";

export const FRESH_MS = 300_000;
export const RETRY_MS = 30_000;
const FILE = "resume.pdf";

export interface ResumeStoreDeps {
  fetchPdf: () => Promise<Uint8Array | null>;
  now?: () => number;
  dir?: string;
  readFile?: (path: string) => Promise<Uint8Array>;
  writeFile?: (path: string, bytes: Uint8Array) => Promise<void>;
  isPdf: (bytes: Uint8Array) => boolean;
}

export function createResumeStore({
  fetchPdf,
  now = Date.now,
  dir,
  readFile,
  writeFile,
  isPdf,
}: ResumeStoreDeps) {
  let copy: Uint8Array | null = null;
  let fetchedAt = -Infinity;
  let retryAt = 0;
  let pending: Promise<Uint8Array | null> | null = null;
  let diskRead: Promise<void> | null = null;

  const fromDisk = () =>
    (diskRead ??= (async () => {
      if (!dir || !readFile) return;
      try {
        const bytes = await readFile(join(dir, FILE));
        // Stale by definition: a refresh runs straight after.
        if (!copy && isPdf(bytes)) copy = bytes;
      } catch {}
    })());

  const refresh = () =>
    (pending ??= (async () => {
      try {
        const bytes = await fetchPdf();
        if (!bytes) {
          retryAt = now() + RETRY_MS;
          return copy;
        }
        copy = bytes;
        fetchedAt = now();
        retryAt = 0;
        if (dir && writeFile)
          await writeFile(join(dir, FILE), bytes).catch(() => {});
        return copy;
      } finally {
        pending = null;
      }
    })());

  return async function getResume(): Promise<Uint8Array | null> {
    await fromDisk();
    const due = now() - fetchedAt >= FRESH_MS && now() >= retryAt;
    if (!copy) return due ? refresh() : null;
    if (due) void refresh();
    return copy;
  };
}
