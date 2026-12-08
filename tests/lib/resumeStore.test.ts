import { describe, expect, it } from "vitest";
import {
  createResumeStore,
  FRESH_MS,
  RETRY_MS,
} from "../../src/lib/resumeStore";
import { isPdf } from "../../src/lib/flowcvPdf";

const pdf = (label: string) => new TextEncoder().encode(`%PDF-1.4 ${label}`);
const DAY = 86_400_000;

function setup({
  answers,
  disk = new Map<string, Uint8Array>(),
}: {
  answers: (Uint8Array | null)[];
  disk?: Map<string, Uint8Array>;
}) {
  let clock = 0;
  const calls = { fetch: 0 };
  const getResume = createResumeStore({
    fetchPdf: async () => {
      calls.fetch++;
      return answers.shift() ?? null;
    },
    isPdf,
    now: () => clock,
    dir: "/cache",
    readFile: async (path) => {
      const bytes = disk.get(path);
      if (!bytes) throw new Error("ENOENT");
      return bytes;
    },
    writeFile: async (path, bytes) => void disk.set(path, bytes),
  });
  const settle = () => new Promise((done) => setTimeout(done, 0));
  return {
    getResume,
    calls,
    disk,
    settle,
    advance: (ms: number) => (clock += ms),
  };
}

describe("createResumeStore", () => {
  it("serves FlowCV's copy and only asks again once it's stale", async () => {
    const store = setup({ answers: [pdf("v1"), pdf("v2")] });
    expect(await store.getResume()).toEqual(pdf("v1"));
    expect(await store.getResume()).toEqual(pdf("v1"));
    expect(store.calls.fetch).toBe(1);

    store.advance(FRESH_MS);
    // Stale: the old copy straight away, the new one once the refresh lands.
    expect(await store.getResume()).toEqual(pdf("v1"));
    await store.settle();
    expect(await store.getResume()).toEqual(pdf("v2"));
  });

  it("keeps the last good copy forever while FlowCV fails", async () => {
    const store = setup({ answers: [pdf("v1")] });
    await store.getResume();
    for (let day = 0; day < 30; day++) {
      store.advance(DAY);
      expect(await store.getResume()).toEqual(pdf("v1"));
      await store.settle();
    }
  });

  it("waits RETRY_MS after a failure before asking FlowCV again", async () => {
    const store = setup({ answers: [pdf("v1"), null, pdf("v2")] });
    await store.getResume();
    store.advance(FRESH_MS);
    await store.getResume();
    await store.settle();
    expect(store.calls.fetch).toBe(2);

    await store.getResume();
    expect(store.calls.fetch).toBe(2);
    store.advance(RETRY_MS);
    await store.getResume();
    await store.settle();
    expect(store.calls.fetch).toBe(3);
    expect(await store.getResume()).toEqual(pdf("v2"));
  });

  it("writes each good copy to the cache directory and reads it back after a restart", async () => {
    const first = setup({ answers: [pdf("v1")] });
    await first.getResume();
    expect(first.disk.get("/cache/resume.pdf")).toEqual(pdf("v1"));

    const restarted = setup({ answers: [], disk: first.disk });
    expect(await restarted.getResume()).toEqual(pdf("v1"));
  });

  it("returns null when there has never been a copy", async () => {
    const store = setup({ answers: [null] });
    expect(await store.getResume()).toBeNull();
  });

  it("ignores a cached file that isn't a PDF", async () => {
    const disk = new Map([
      ["/cache/resume.pdf", new TextEncoder().encode("<html>")],
    ]);
    const store = setup({ answers: [null], disk });
    expect(await store.getResume()).toBeNull();
  });
});
