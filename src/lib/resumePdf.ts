import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const LIVE = "/api/resume.pdf";
const BUILT = "/resume-snapshot.pdf";
// FlowCV takes about 6 s to make the PDF, which the route pays when its
// cache is cold. Past this, the build copy goes up first.
const PATIENCE_MS = 1500;
// Canvases past this many device pixels get slow and some browsers drop them.
const MAX_PIXELS = 16_000_000;

async function fetchPdf(src: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const head = new TextDecoder().decode(bytes.subarray(0, 5));
    return head === "%PDF-" ? bytes : null;
  } catch {
    return null;
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

const pdfjsLoaded = () =>
  import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    return pdfjs;
  });

async function openPdf(bytes: Uint8Array) {
  const pdfjs = await pdfjsLoaded();
  // pdf.js takes ownership of the buffer it's given, so it gets a copy.
  return pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false })
    .promise;
}

/**
 * The live copy, or the build copy while the live one is slow. `onNewer` gets
 * the live copy later if it turns up and differs. Throws when neither loads.
 */
export async function loadResume(
  onNewer: (pdf: PDFDocumentProxy) => void,
): Promise<PDFDocumentProxy> {
  void pdfjsLoaded();
  const live = fetchPdf(LIVE);
  const quick = await Promise.race([
    live,
    new Promise<"slow">((done) => setTimeout(done, PATIENCE_MS, "slow")),
  ]);
  const shown =
    quick === "slow"
      ? ((await fetchPdf(BUILT)) ?? (await live))
      : (quick ?? (await fetchPdf(BUILT)));
  if (!shown) throw new Error("No copy of the resume could be loaded");

  if (quick === "slow") {
    void live.then(async (bytes) => {
      if (bytes && !sameBytes(bytes, shown)) onNewer(await openPdf(bytes));
    });
  }
  return openPdf(shown);
}

export async function loadPages(pdf: PDFDocumentProxy) {
  const pages: PDFPageProxy[] = [];
  for (let number = 1; number <= pdf.numPages; number++)
    pages.push(await pdf.getPage(number));
  return pages;
}

/** The page at `width` CSS pixels wide. */
export const viewportAt = (page: PDFPageProxy, width: number) =>
  page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draws `region` of the page (CSS pixels of a page `width` wide) into
 * `canvas` at `density` device pixels per CSS pixel. pdf.js draws the text
 * from the PDF's own fonts at that size, so it's as sharp as the screen.
 * Returns the task so a newer draw can cancel it.
 */
export function paint(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  width: number,
  region: Region,
  density: number,
) {
  const scale = Math.min(
    density,
    Math.sqrt(MAX_PIXELS / (region.width * region.height)),
  );
  const viewport = viewportAt(page, width);
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  return page.render({
    canvasContext: canvas.getContext("2d")!,
    viewport,
    transform: [scale, 0, 0, scale, -region.x * scale, -region.y * scale],
  });
}

/** Transparent text over the canvas, so the resume can be selected and found. */
export async function textLayer(
  page: PDFPageProxy,
  viewport: PageViewport,
  container: HTMLElement,
) {
  const { TextLayer } = await pdfjsLoaded();
  container.replaceChildren();
  container.style.setProperty("--scale-factor", String(viewport.scale));
  await new TextLayer({
    textContentSource: page.streamTextContent(),
    container,
    viewport,
  }).render();
}

export interface PageLink {
  url: string;
  left: number;
  top: number;
  width: number;
  height: number;
  focusable: boolean;
}

/** Link boxes as percentages of the page. FlowCV links every word
 *  separately, so only the first box per URL is focusable. */
export async function pageLinks(page: PDFPageProxy): Promise<PageLink[]> {
  const viewport = page.getViewport({ scale: 1 });
  const seen = new Set<string>();
  const links: PageLink[] = [];
  for (const annotation of await page.getAnnotations()) {
    if (annotation.subtype !== "Link" || !annotation.url) continue;
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(
      annotation.rect,
    );
    links.push({
      url: annotation.url,
      left: (Math.min(x1, x2) / viewport.width) * 100,
      top: (Math.min(y1, y2) / viewport.height) * 100,
      width: (Math.abs(x2 - x1) / viewport.width) * 100,
      height: (Math.abs(y2 - y1) / viewport.height) * 100,
      focusable: !seen.has(annotation.url),
    });
    seen.add(annotation.url);
  }
  return links;
}
