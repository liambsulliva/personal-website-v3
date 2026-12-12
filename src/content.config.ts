import { defineCollection } from "astro:content";
import { careerSchema, entriesSchema, sectionsSchema } from "./lib/contentSchemas";
export { WINGS, LAYOUTS } from "./lib/contentSchemas";
import { glob } from "astro/loaders";

/** Career: rendered as Figma TimelineRow (35:370). */
const career = defineCollection({
  loader: glob({ pattern: "**/*.{md,yaml,yml}", base: "./src/content/career" }),
  schema: careerSchema,
});

/**
 * Entries: everything on /engineering, /design and /writing. Each one sits in
 * a section of its wing's page, and the section's layout decides which card it
 * renders as. A body is a write-up at /<wing>/<slug>; no body ⇒ the card links
 * to `href` (or `github`). Every field is open to every entry; the layouts
 * use what they need. Images are ids under site/.
 */
const entries = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/entries" }),
  schema: entriesSchema,
});

/** Sections: one file per wing (sections/<wing>.yaml), top to bottom. */
const sections = defineCollection({
  loader: glob({ pattern: "*.{yaml,yml}", base: "./src/content/sections" }),
  schema: sectionsSchema,
});

export const collections = { career, entries, sections };
