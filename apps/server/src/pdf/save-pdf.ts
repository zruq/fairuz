import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

export type PdfiumWithHeap = WrappedPdfiumModule & {
  pdfium: WrappedPdfiumModule['pdfium'] & { HEAPU8: Uint8Array };
};

/** The bytes of a document that PDFium made. */
export function savePdf(mod: PdfiumWithHeap, document: number): Buffer {
  const { malloc, free } = mod.pdfium.wasmExports;
  const writer = mod.PDFiumExt_OpenFileWriter();
  try {
    mod.PDFiumExt_SaveAsCopy(document, writer);
    const size = mod.PDFiumExt_GetFileWriterSize(writer);
    const data = size > 0 ? malloc(size) : 0;
    if (!data) throw new Error('Failed to save the PDF');
    try {
      mod.PDFiumExt_GetFileWriterData(writer, data, size);
      return Buffer.from(mod.pdfium.HEAPU8.slice(data, data + size));
    } finally {
      free(data);
    }
  } finally {
    mod.PDFiumExt_CloseFileWriter(writer);
  }
}
