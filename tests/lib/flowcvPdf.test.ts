import { describe, expect, it } from "vitest";
import { FLOWCV_PDF_URL, fetchResumePdf, isPdf } from "../../src/lib/flowcvPdf";

const pdf = new TextEncoder().encode("%PDF-1.4 resume");
const respond = (body: BodyInit | null, status = 200) =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("FLOWCV_PDF_URL", () => {
  it("asks FlowCV for the resume the Resume link points at", () => {
    expect(FLOWCV_PDF_URL).toBe(
      "https://app.flowcv.com/api/public/download_resume?token=ida15ih5ad",
    );
  });
});

describe("fetchResumePdf", () => {
  it("returns the PDF", async () => {
    expect(await fetchResumePdf(respond(pdf))).toEqual(pdf);
  });

  it("returns null for anything that isn't a PDF", async () => {
    expect(
      await fetchResumePdf(respond("<html>rate limited</html>")),
    ).toBeNull();
    expect(await fetchResumePdf(respond(pdf, 429))).toBeNull();
    expect(
      await fetchResumePdf((async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch),
    ).toBeNull();
  });
});

describe("isPdf", () => {
  it("checks the magic bytes", () => {
    expect(isPdf(pdf)).toBe(true);
    expect(isPdf(new Uint8Array())).toBe(false);
  });
});
