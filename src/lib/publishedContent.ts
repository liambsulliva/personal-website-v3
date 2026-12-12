import { readFileSync, statSync } from "node:fs";
import type { CollectionEntry } from "astro:content";

interface Snapshot {
  version: number;
  entries: CollectionEntry<"entries">[];
  career: Pick<CollectionEntry<"career">, "data">[];
  sections: Record<string, CollectionEntry<"sections">["data"]["sections"]>;
}

let previous: { key: string; value: Snapshot } | undefined;

export const publishedContent = () => {
  const file = process.env.CONTENT_SNAPSHOT;
  if (!file) return;
  const stat = statSync(file, { bigint: true });
  const key = [file, stat.ino, stat.mtimeNs].join(":");
  if (previous?.key === key) return previous.value;
  const value: Snapshot = JSON.parse(readFileSync(file, "utf8"));
  if (value.version !== 1) throw new Error("Unsupported content version");
  value.entries.forEach(({ data }) => {
    if (data.date) data.date = new Date(data.date);
  });
  previous = { key, value };
  return value;
};
