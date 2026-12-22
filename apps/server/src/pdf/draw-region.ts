import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { NormalizedBBox } from '@fairuz/contracts';

export type PdfiumWithHeap = WrappedPdfiumModule & {
  pdfium: WrappedPdfiumModule['pdfium'] & { HEAPU8: Uint8Array };
};

export interface DrawnRegion {
  rgba: Uint8Array;
  width: number;
  height: number;
}

/** The whole page in pixels, and where in it a bitmap of a part begins. */
export interface PageInPixels {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Draws a part of a page, exactly as the reader does. How long that takes is up to the file. `over`
 * draws on the bitmap after it: ink, which the process that reads pages has no use for and could
 * not load.
 */
export function drawRegion(
  mod: PdfiumWithHeap,
  docPtr: number,
  pageNum: number,
  bbox: NormalizedBBox,
  dpi: number,
  over?: (bitmap: number, page: PageInPixels) => void,
): DrawnRegion {
  const scale = dpi / 72;
  const pagePtr = mod.FPDF_LoadPage(docPtr, pageNum - 1);
  if (!pagePtr) {
    throw new Error(`Failed to load PDF page ${pageNum}`);
  }
  try {
    const pw = mod.FPDF_GetPageWidthF(pagePtr);
    const ph = mod.FPDF_GetPageHeightF(pagePtr);
    const fullW = Math.max(1, Math.round(pw * scale));
    const fullH = Math.max(1, Math.round(ph * scale));
    const cropX = Math.max(0, Math.min(fullW - 1, Math.round(bbox.x * fullW)));
    const cropY = Math.max(0, Math.min(fullH - 1, Math.round(bbox.y * fullH)));
    const cropW = Math.max(1, Math.min(fullW - cropX, Math.round(bbox.width * fullW)));
    const cropH = Math.max(1, Math.min(fullH - cropY, Math.round(bbox.height * fullH)));

    const byteLen = cropW * cropH * 4;
    const bufPtr = mod.pdfium.wasmExports.malloc(byteLen);
    if (!bufPtr) {
      throw new Error(`Failed to allocate ${byteLen} bytes for PDFium crop render`);
    }
    try {
      const bmp = mod.FPDFBitmap_CreateEx(cropW, cropH, 4, bufPtr, cropW * 4);
      if (!bmp) {
        throw new Error('FPDFBitmap_CreateEx failed');
      }
      try {
        mod.FPDFBitmap_FillRect(bmp, 0, 0, cropW, cropH, 0xffffffff);
        // FPDF_ANNOT (0x01) | FPDF_REVERSE_BYTE_ORDER (0x10 -> RGBA)
        mod.FPDF_RenderPageBitmap(bmp, pagePtr, -cropX, -cropY, fullW, fullH, 0, 0x01 | 0x10);
        over?.(bmp, { width: fullW, height: fullH, offsetX: cropX, offsetY: cropY });
        const rgba = new Uint8Array(mod.pdfium.HEAPU8.subarray(bufPtr, bufPtr + byteLen));
        return { rgba, width: cropW, height: cropH };
      } finally {
        mod.FPDFBitmap_Destroy(bmp);
      }
    } finally {
      mod.pdfium.wasmExports.free(bufPtr);
    }
  } finally {
    mod.FPDF_ClosePage(pagePtr);
  }
}
