// The checks on JSON from outside the type system: the gallery's API
// responses and the photo index.
import { describe, expect, it } from "vitest";
import { isAlbumView } from "../../src/lib/albumData";
import { isPhotoResource } from "../../src/lib/photos";
import { emptyIndex, parseIndex } from "../../src/lib/photo-model/index.ts";

const photo = { public_id: "a", secure_url: "/img/upload/va/a.webp", width: 3000, height: 2000 };
const view = {
  path: "2026-otakon-2026",
  title: "Otakon 2026",
  crumbs: [{ path: "2026-otakon-2026", title: "Otakon 2026" }],
  tiles: [{ path: "2026-otakon-2026/day-1", title: "Day 1", details: "Jul 2026 · 5 photos", previews: [{ key: "a", src: "/a.webp" }] }],
};

describe("API responses", () => {
  it("takes a photo and an album view as the routes send them", () => {
    expect([isPhotoResource(photo), isAlbumView(view)]).toEqual([true, true]);
  });

  it("refuses ones that changed shape", () => {
    expect(isPhotoResource({ ...photo, width: "3000" })).toBe(false);
    expect(isPhotoResource(null)).toBe(false);
    expect(isAlbumView({ ...view, crumbs: undefined })).toBe(false);
    expect(isAlbumView({ ...view, tiles: [{ ...view.tiles[0], previews: [{ key: "a" }] }] })).toBe(false);
  });
});

describe("parseIndex", () => {
  it("reads an index, and gives one without folders an empty set", () => {
    const { folders, ...rest } = emptyIndex();
    expect(parseIndex(JSON.stringify(rest)).folders).toEqual({});
    expect(parseIndex(JSON.stringify({ ...emptyIndex(), photos: { a: { kind: "photo" } } })).photos).toEqual({ a: { kind: "photo" } });
  });

  it("refuses anything that isn't one", () => {
    for (const index of [null, [], { ...emptyIndex(), indexVersion: 2 }, { ...emptyIndex(), photos: null }, { ...emptyIndex(), photos: [] }, { ...emptyIndex(), photos: { a: "photo" } }, { ...emptyIndex(), folders: { x: 1 } }]) {
      expect(() => parseIndex(JSON.stringify(index))).toThrow("not a photo index");
    }
  });
});
