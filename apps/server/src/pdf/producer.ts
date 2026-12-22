import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

/** The program a PDF says it was made by; empty when it does not say. */
export function producerOf(mod: WrappedPdfiumModule, document: number): string {
  const { malloc, free } = mod.pdfium.wasmExports;
  const size = mod.FPDF_GetMetaText(document, 'Producer', 0, 0);
  const text = size > 0 ? malloc(size) : 0;
  if (!text) return '';
  try {
    mod.FPDF_GetMetaText(document, 'Producer', text, size);
    return mod.pdfium.UTF16ToString(text);
  } finally {
    free(text);
  }
}
