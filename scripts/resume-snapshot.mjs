// Copies the built /resume-snapshot.pdf (src/pages/resume-snapshot.pdf.ts, fetched from FlowCV at
// build time) over src/data/resume.pdf, the copy builds fall back to when FlowCV
// is down. Run after `astro build` for either target.
import { existsSync } from "node:fs";
import { copyFile, readFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const OUT = join(ROOT, "src/data/resume.pdf");
const BUILT = [join(ROOT, "dist/client"), join(ROOT, ".vercel/output/static")]
  .map((dir) => join(dir, "resume-snapshot.pdf"))
  .find(existsSync);
if (!BUILT)
  throw new Error("No built /resume-snapshot.pdf. Run `astro build` first.");

const head = (await readFile(BUILT)).subarray(0, 5).toString();
if (head !== "%PDF-") throw new Error(`${BUILT} is not a PDF.`);
await copyFile(BUILT, OUT);
console.log(`Updated ${OUT}`);
