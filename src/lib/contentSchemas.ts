import { z } from "astro/zod";
export const WINGS = ["engineering", "design", "writing"] as const;
export const LAYOUTS = ["list", "grid-3", "grid-2-wide", "hero", "feed"] as const;

export const careerSchema = z.object({
  kind: z.enum(["experience", "education"]),
  company: z.string(),
  role: z.string(),
  dates: z.string(),
  // Figma's Education row renders "Pitt", so 4 rather than 2.
  monogram: z.string().max(4).optional(),
  logo: z.string().optional(), // image id (site/career/*)
  // One-color wordmark that disappears on the dark field: render it white there.
  whiteLogoOnDark: z.boolean().default(false),
  href: z.url(),
  order: z.number().default(0),
  badges: z.array(z.string()).default([]), // tools used on the job
});

export const entriesSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  wing: z.enum(WINGS),
  section: z.string(), // a `key` in src/content/sections/<wing>.yaml
  kind: z.string().optional(), // meta label: "Case Study", "Logo", "Blog", …
  date: z.coerce.date().optional(),
  href: z.string().optional(), // card link without a write-up; the write-up's demo button with one
  external: z.boolean().default(true),
  github: z.url().optional(),
  image: z.string().optional(),
  hero: z.string().optional(), // write-up hero when different from image
  heroFit: z.enum(["cover", "contain"]).default("cover"), // contain: transparent art, no crop or frame
  badges: z.array(z.string()).default([]), // cards show the first three
  languages: z
    .array(z.object({ name: z.string(), pct: z.number() }))
    .optional(), // Figma LanguageBar; omit component if empty
  role: z.array(z.string()).optional(),
  team: z.array(z.string()).optional(),
  tools: z.array(z.string()).optional(),
  timeline: z.array(z.string()).optional(),
  subtitle: z.string().optional(),
  featured: z.boolean().default(false), // the FeaturedArticle atop its wing's page (one per page)
  // Kept in the repo but off the site: no card, no write-up page, not in the sitemap.
  hidden: z.boolean().default(false),
});

export const sectionsSchema = z.object({
  sections: z
    .array(
      z.object({
        key: z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/),
        heading: z.string(), // "" renders no label
        layout: z.enum(LAYOUTS),
        sort: z.enum(["custom", "oldest", "newest"]).default("custom"),
        order: z.array(z.string()).default([]), // custom order (entry slugs)
      }),
    )
    .refine((list) => new Set(list.map((s) => s.key)).size === list.length, { error: "section keys must be unique" }),
});
