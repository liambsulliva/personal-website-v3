import { RESUME_URL } from "./sections";

// FlowCV's own Download button calls this endpoint. FlowCV has no documented
// API, so this is the one source that doesn't depend on its page markup.
const token = RESUME_URL.split("/").pop()!;
export const FLOWCV_PDF_URL = `https://app.flowcv.com/api/public/download_resume?token=${token}`;

const MAX_BYTES = 10 * 1024 * 1024;

export function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes.length <= MAX_BYTES &&
    new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-"
  );
}

/** The current resume from FlowCV, or null when it can't be had. */
export async function fetchResumePdf(
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  try {
    const response = await fetchImpl(FLOWCV_PDF_URL, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return isPdf(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

export const PDF_HEADERS = {
  "Content-Type": "application/pdf",
  "Content-Disposition": 'inline; filename="Liam-Sullivan-Resume.pdf"',
  "X-Content-Type-Options": "nosniff",
};
