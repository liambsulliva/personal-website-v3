import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import Lightbox from "yet-another-react-lightbox";
import type { GenericSlide } from "yet-another-react-lightbox";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import "./ResumeLightbox.css";
import { RESUME_URL } from "../../lib/sections";
import {
  loadPages,
  loadResume,
  pageLinks,
  paint,
  textLayer,
  viewportAt,
  type PageLink,
  type Region,
} from "../../lib/resumePdf";
import { LIGHTBOX_PADDING, springEasing } from "./lightboxFlight";

interface ResumeSlide extends GenericSlide {
  type: "resume";
}

declare module "yet-another-react-lightbox" {
  interface SlideTypes {
    resume: ResumeSlide;
  }
}

interface ResumeSheet {
  page: PDFPageProxy;
  ratio: number; // height / width
  links: PageLink[];
}

type Resume = ResumeSheet[] | "failed" | null;

const SLIDES: ResumeSlide[] = [{ type: "resume" }];
const LETTER = 11 / 8.5;
// Below this the screen-sized canvas is already sharp enough.
const DETAIL_FROM = 1.05;

const isReducedMotion = () =>
  document.documentElement.hasAttribute("data-reduced-motion");
const density = () => Math.min(window.devicePixelRatio || 1, 3);

async function toSheets(pdf: PDFDocumentProxy): Promise<ResumeSheet[]> {
  return Promise.all(
    (await loadPages(pdf)).map(async (page) => {
      const { width, height } = page.getViewport({ scale: 1 });
      return { page, ratio: height / width, links: await pageLinks(page) };
    }),
  );
}

/** YARL's zoom wrapper sets `scale(z) translateX(x) translateY(y)` inline. */
function readZoom(wrapper: HTMLElement | null) {
  const match = wrapper?.style.transform.match(
    /scale\(([-\d.e]+)\)\s*translateX\(([-\d.e]+)px\)\s*translateY\(([-\d.e]+)px\)/,
  );
  if (!match) return { zoom: 1, x: 0, y: 0 };
  return { zoom: +match[1]!, x: +match[2]!, y: +match[3]! };
}

/**
 * One page: a canvas drawn at the page's size on screen, and while zoomed a
 * second canvas over just the part in view, drawn again from the PDF at the
 * zoomed size. So the text stays as sharp as the screen at any zoom, and the
 * canvases never grow past about a screenful of pixels.
 */
function Sheet({
  sheet,
  width,
  detail,
}: {
  sheet: ResumeSheet;
  width: number;
  detail: (Region & { density: number }) | null;
}) {
  const height = width * sheet.ratio;
  const base = useRef<HTMLCanvasElement>(null);
  const zoomed = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!base.current || width === 0) return;
    const task = paint(
      sheet.page,
      base.current,
      width,
      { x: 0, y: 0, width, height },
      density(),
    );
    task.promise.catch(() => {});
    return () => task.cancel();
  }, [sheet, width, height]);

  useEffect(() => {
    if (!text.current || width === 0) return;
    void textLayer(sheet.page, viewportAt(sheet.page, width), text.current);
  }, [sheet, width]);

  // A newer region waits for the draw in progress rather than cancelling it,
  // so the zoomed text keeps up during a pinch instead of never landing.
  const busy = useRef(false);
  const queued = useRef(detail);
  queued.current = detail;
  const drawDetail = useRef(() => {});
  drawDetail.current = () => {
    const shown = zoomed.current;
    const region = queued.current;
    if (busy.current || !shown) return;
    if (!region) {
      shown.hidden = true;
      return;
    }
    busy.current = true;
    const canvas = document.createElement("canvas");
    const task = paint(sheet.page, canvas, width, region, region.density);
    task.promise
      .then(() => {
        shown.width = canvas.width;
        shown.height = canvas.height;
        shown.getContext("2d")!.drawImage(canvas, 0, 0);
        Object.assign(shown.style, {
          left: `${region.x}px`,
          top: `${region.y}px`,
          width: `${region.width}px`,
          height: `${region.height}px`,
        });
        shown.hidden = false;
      })
      .catch(() => {})
      .finally(() => {
        busy.current = false;
        if (queued.current !== region) drawDetail.current();
      });
  };
  useEffect(() => drawDetail.current(), [detail]);

  return (
    <div className="resume-sheet" style={{ width, height }}>
      <canvas ref={base} className="resume-sheet__base" aria-hidden />
      <canvas
        ref={zoomed}
        className="resume-sheet__detail"
        aria-hidden
        hidden
      />
      <div ref={text} className="textLayer" />
      <div className="resume-sheet__links">
        {sheet.links.map((link, i) => (
          <a
            key={i}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={link.focusable ? undefined : -1}
            aria-hidden={link.focusable ? undefined : true}
            aria-label={
              link.focusable
                ? link.url.replace(/^mailto:|^tel:/, "")
                : undefined
            }
            style={{
              left: `${link.left}%`,
              top: `${link.top}%`,
              width: `${link.width}%`,
              height: `${link.height}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function ResumeSlideView({
  resume,
  rect,
}: {
  resume: Resume;
  rect: { width: number; height: number };
}) {
  const sheets = Array.isArray(resume) ? resume : null;
  const ratios = sheets?.map((sheet) => sheet.ratio) ?? [LETTER];
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const width = Math.floor(Math.min(rect.width, rect.height / total));
  const stack = useRef<HTMLDivElement>(null);

  // Rises from below the screen on the album stacks' spring.
  useLayoutEffect(() => {
    if (isReducedMotion() || !stack.current) return;
    const rise = window.innerHeight / 2 + stack.current.offsetHeight / 2;
    stack.current.animate(
      [{ transform: `translateY(${rise}px)` }, { transform: "none" }],
      { duration: 480, easing: springEasing(0.7) },
    );
  }, []);

  // The part of each page in view, in that page's own CSS pixels.
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  useEffect(() => {
    const wrapper = stack.current?.parentElement ?? null;
    if (!wrapper) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = readZoom(wrapper);
        setView((prev) =>
          prev.zoom === next.zoom && prev.x === next.x && prev.y === next.y
            ? prev
            : next,
        );
      });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(wrapper, { attributeFilter: ["style"] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [sheets]);

  if (resume === "failed")
    return (
      <iframe
        className="resume-frame"
        src={RESUME_URL}
        title="Liam Sullivan's resume"
        style={{ width: Math.min(rect.width, 820), height: rect.height }}
      />
    );

  const stackHeight = width * total;
  const detailFor = (top: number, height: number) => {
    if (view.zoom < DETAIL_FROM) return null;
    // The wrapper scales about the centre of the screen, then shifts by x, y.
    const halfWidth = window.innerWidth / 2 / view.zoom;
    const halfHeight = window.innerHeight / 2 / view.zoom;
    const left = Math.max(0, Math.floor(width / 2 - view.x - halfWidth));
    const right = Math.min(width, Math.ceil(width / 2 - view.x + halfWidth));
    const y0 = stackHeight / 2 - view.y - halfHeight - top;
    const y1 = stackHeight / 2 - view.y + halfHeight - top;
    const upper = Math.max(0, Math.floor(y0));
    const lower = Math.min(height, Math.ceil(y1));
    if (right <= left || lower <= upper) return null;
    return {
      x: left,
      y: upper,
      width: right - left,
      height: lower - upper,
      density: density() * view.zoom,
    };
  };

  let top = 0;
  return (
    <div ref={stack} className="resume-stack" style={{ width }}>
      {sheets ? (
        sheets.map((sheet, i) => {
          const height = width * sheet.ratio;
          const detail = detailFor(top, height);
          top += height;
          return <Sheet key={i} sheet={sheet} width={width} detail={detail} />;
        })
      ) : (
        <div
          className="resume-sheet"
          style={{ width, height: width * LETTER }}
          role="status"
          aria-label="Loading resume"
        />
      )}
    </div>
  );
}

function ResumeLightbox() {
  const [open, setOpen] = useState(true);
  const [resume, setResume] = useState<Resume>(null);
  const [wide, setWide] = useState(() => window.innerWidth >= 768);

  useEffect(() => {
    setLightboxOpen = setOpen;
  }, []);

  useEffect(() => {
    const show = (pdf: PDFDocumentProxy) => toSheets(pdf).then(setResume);
    loadResume((newer) => void show(newer))
      .then(show)
      .catch(() => setResume("failed"));
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const change = () => setWide(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);

  return (
    <Lightbox
      open={open}
      close={() => {
        setOpen(false);
        onUserClose();
      }}
      slides={SLIDES}
      plugins={[Zoom]}
      zoom={{ supports: ["resume"], maxZoom: 6 }}
      // 2rem above and below on a desktop, the gallery's padding on a phone.
      carousel={{ finite: true, padding: `${wide ? 32 : LIGHTBOX_PADDING}px` }}
      controller={{ closeOnBackdropClick: true }}
      animation={
        isReducedMotion()
          ? { fade: 0, zoom: 0 }
          : { fade: 250, zoom: 300, easing: { fade: "ease" } }
      }
      labels={{
        Lightbox: "Resume",
        "Photo gallery": "Resume",
        Close: "Close resume",
      }}
      render={{
        buttonPrev: () => null,
        buttonNext: () => null,
        slide: ({ slide, rect }) =>
          slide.type === "resume" ? (
            <ResumeSlideView resume={resume} rect={rect} />
          ) : undefined,
      }}
    />
  );
}

let setLightboxOpen: ((open: boolean) => void) | null = null;
let onUserClose = () => {};

/** Opens the resume lightbox, mounting it the first time. `onClose` runs
 *  when the visitor closes it, not when closeResume() does. */
export function openResume(onClose: () => void) {
  onUserClose = onClose;
  if (setLightboxOpen) return setLightboxOpen(true);
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(host).render(<ResumeLightbox />);
}

export function closeResume() {
  setLightboxOpen?.(false);
}
