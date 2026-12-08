import type { APIRoute } from "astro";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fetchResumePdf, PDF_HEADERS } from "../lib/flowcvPdf";

// Baked in at build time from FlowCV, or from the committed snapshot when
// FlowCV is down then. /api/resume.pdf falls back to this file.
export const prerender = true;

export const GET: APIRoute = async () => {
  const bytes =
    (await fetchResumePdf()) ??
    new Uint8Array(await readFile(resolve("src/data/resume.pdf")));
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: PDF_HEADERS,
  });
};
