// Photography albums, worked out from the folders in the photo library (the
// photo index). Server only.
import { ancestry, buildAlbums, isShown, resolveLink } from "./photo-model/albums.ts";
import type { ShownAlbum } from "./photo-model/albums.ts";
import { cloudinaryTransform } from "./cloudinaryImage";
import { absoluteUrl, deliveryUrl, perIndex } from "./photoIndex";
import type { AlbumCard, AlbumView, StackPhoto } from "./albumData";

const albums = perIndex(buildAlbums);

/** The top-level albums that are shown, newest first. */
export const listAlbums = (): ShownAlbum[] => albums()?.top ?? [];

/** The shown album a link means today, old links included. */
export function findAlbum(link: string): ShownAlbum | null {
  const all = albums();
  return all ? resolveLink(all, link) : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Stack label: `May 2026 · 24 photos`, or `2024 · 12 photos` when undated. */
export function albumDetails({ date, year, count }: Pick<ShownAlbum, "date" | "year" | "count">): string {
  const when = date ? `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}` : String(year);
  return `${when} · ${count} ${count === 1 ? "photo" : "photos"}`;
}

const STACK_CARD_TRANSFORM = "c_fill,w_352,h_440,f_auto,q_auto";

export const toStackPhoto = (publicId: string): StackPhoto => ({
  key: publicId,
  src: cloudinaryTransform(deliveryUrl(publicId), STACK_CARD_TRANSFORM),
});

export const toAlbumCard = (album: ShownAlbum): AlbumCard => ({
  path: album.path,
  title: album.title,
  details: albumDetails(album),
  previews: album.cover.map((id) => toStackPhoto(id)),
});

/** What the gallery needs to show an album, besides its photos. */
export const toAlbumView = (album: ShownAlbum): AlbumView => ({
  path: album.path,
  title: album.title,
  crumbs: ancestry(albums()!, album).map(({ path, title }) => ({ path, title })),
  tiles: album.subs.filter(isShown).map(toAlbumCard),
});

/** A shared album link's preview image: the cover, cropped to the 1200×630
 *  Open Graph card. JPEG, since link scrapers don't all take WebP/AVIF. */
export const toOgImage = (publicId: string): string =>
  absoluteUrl(cloudinaryTransform(deliveryUrl(publicId), "c_fill,g_auto,w_1200,h_630,f_jpg,q_auto"));
