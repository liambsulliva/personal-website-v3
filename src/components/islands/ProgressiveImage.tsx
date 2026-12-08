import { useEffect, useState } from "react";

// v2 ProgressiveImage (commit d0baf91): skeleton → 480px placeholder → srcset
// upgrade that, once requested, stays requested. v3 additions: site tokens for
// the skeleton, catching placeholders that finished loading before SSR
// hydration attached onLoad, leaving the placeholder visible until the
// island mounts so SSR'd photos paint without waiting on hydration (or JS),
// and trying a failed placeholder again rather than leaving the skeleton up.
interface ProgressiveImageProps {
  placeholderSrc: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  upgrade?: boolean;
  loading?: "eager" | "lazy";
  draggable?: boolean;
  objectFit?: "cover" | "fill";
  /** false: the placeholder appears without its opacity fade (lightbox
   *  handoff, where it must be opaque on its first painted frame). */
  fadeIn?: boolean;
  onUpgradeLoad?: () => void;
}

/** Tries before a placeholder is given up on; the resizer answers 503 when it's swamped. */
export const PLACEHOLDER_RETRIES = 4;

/** A fresh URL per try: a browser won't fetch a URL that just failed again. */
export const retrySrc = (src: string, attempt: number) => (attempt ? `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}` : src);

/** 5 s (the resizer's Retry-After), doubling, with jitter so a page's tiles don't all come back at once. */
export const retryDelay = (attempt: number) => 5000 * 2 ** attempt + Math.random() * 2000;

export default function ProgressiveImage({
  placeholderSrc,
  srcSet,
  sizes,
  alt,
  upgrade = true,
  loading = "lazy",
  draggable,
  objectFit = "cover",
  fadeIn = true,
  onUpgradeLoad,
}: ProgressiveImageProps) {
  const baseClassName = `absolute inset-0 h-full w-full ${objectFit === "fill" ? "object-fill" : "object-cover"}`;
  const layerClassName = `${baseClassName} transition-opacity duration-300`;
  const placeholderClassName = fadeIn ? layerClassName : baseClassName;
  const [placeholderLoaded, setPlaceholderLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [upgradeRequested, setUpgradeRequested] = useState(upgrade);
  const [upgradeLoaded, setUpgradeLoaded] = useState(false);
  // false on the server and the hydrating render, so both emit the same
  // visible markup; the fade only takes over once React owns the element.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!failed || attempt >= PLACEHOLDER_RETRIES) return;
    const timer = setTimeout(() => {
      setAttempt(attempt + 1);
      setFailed(false);
    }, retryDelay(attempt));
    return () => clearTimeout(timer);
  }, [failed, attempt]);

  if (upgrade && !upgradeRequested) {
    setUpgradeRequested(true);
  }

  return (
    <>
      {!placeholderLoaded && <div className="absolute inset-0 animate-pulse bg-skeleton" />}
      <img
        src={retrySrc(placeholderSrc, attempt)}
        alt={alt}
        loading={loading}
        decoding="async"
        draggable={draggable}
        className={`${placeholderClassName} ${placeholderLoaded || !mounted ? "opacity-100" : "opacity-0"}`}
        onLoad={() => setPlaceholderLoaded(true)}
        onError={() => setFailed(true)}
        ref={(img) => {
          if (!img?.complete || placeholderLoaded) return;
          if (img.naturalWidth > 0) setPlaceholderLoaded(true);
          // Failed before hydration attached onError. Right after a retry the
          // old, broken request is still current, so its URL tells them apart.
          else if (img.currentSrc && img.currentSrc === img.src && !failed) setFailed(true);
        }}
      />
      {srcSet && upgradeRequested && placeholderLoaded && (
        <img
          // `sizes` must be set before `srcSet` and `src` so the first
          // candidate selection sees it.
          sizes={sizes}
          srcSet={srcSet}
          src={placeholderSrc}
          alt=""
          aria-hidden
          loading={loading}
          decoding="async"
          draggable={draggable}
          className={`${layerClassName} ${upgradeLoaded ? "opacity-100" : "opacity-0"}`}
          onLoad={() => {
            setUpgradeLoaded(true);
            onUpgradeLoad?.();
          }}
        />
      )}
    </>
  );
}
