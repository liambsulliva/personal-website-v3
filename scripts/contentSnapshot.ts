import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { careerSchema, entriesSchema, sectionsSchema, WINGS } from "../src/lib/contentSchemas.ts";

const root = process.argv[2] ?? "src/content";
const read = (file: string) => readFileSync(join(root, file), "utf8");
const files = (dir: string, suffix: string) =>
  readdirSync(join(root, dir)).filter((name) => !name.startsWith(".") && name.endsWith(suffix)).sort();
const link = (value?: string) => {
  if (value && !["http:", "https:", "mailto:"].includes(new URL(value, "https://example.org").protocol))
    throw new Error("Unsupported link protocol");
};

const career = files("career", ".yaml").map((name) => {
  const data = careerSchema.parse(parse(read("career/" + name)));
  link(data.href);
  return { data };
});
const sections = Object.fromEntries(WINGS.map((wing) => [
  wing, sectionsSchema.parse(parse(read("sections/" + wing + ".yaml"))).sections,
]));
const compiled = createHash("sha256");
const entries = files("entries", ".mdx").map((name) => {
  const source = read("entries/" + name);
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!match || !/^[a-z0-9_-]+\.mdx$/.test(name)) throw new Error("Invalid entry " + name);
  const data = entriesSchema.parse(parse(match[1]!));
  link(data.href);
  link(data.github);
  if (!data.hidden && !sections[data.wing]?.some((section) => section.key === data.section))
    throw new Error("Unknown section in " + name);
  const body = source.slice(match[0].length).trim();
  if (body) compiled.update(JSON.stringify([name, source]));
  return { id: name.slice(0, -4), data, body: body ? "compiled" : "" };
});
process.stdout.write(compiled.digest("hex") + "\n" + JSON.stringify({ version: 1, career, sections, entries }));
