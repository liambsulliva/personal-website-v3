import type { APIRoute } from "astro";
import { readFile, rename, writeFile } from "node:fs/promises";
import { fetchResumePdf, isPdf, PDF_HEADERS } from "../../lib/flowcvPdf";
import { createResumeStore } from "../../lib/resumeStore";
import { resumeCacheDir } from "../../lib/serverEnv";

export const prerender = false;

const getResume = createResumeStore({
  fetchPdf: () => fetchResumePdf(),
  isPdf,
  dir: resumeCacheDir(),
  readFile: async (path) => new Uint8Array(await readFile(path)),
  // Written beside the old copy and renamed over it, so a crash mid-write
  // never leaves half a PDF.
  writeFile: async (path, bytes) => {
    await writeFile(`${path}.tmp`, bytes);
    await rename(`${path}.tmp`, path);
  },
});

export const GET: APIRoute = async () => {
  const bytes = await getResume().catch(() => null);
  // No copy since this server started (and none on disk): the build's.
  if (!bytes)
    return new Response(null, {
      status: 302,
      headers: { Location: "/resume-snapshot.pdf" },
    });

  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      ...PDF_HEADERS,
      "Cache-Control":
        "public, max-age=300, s-maxage=300, stale-while-revalidate=86400",
    },
  });
};
