import { msg } from '@lingui/core/macro';
import type { ImageMimeType } from '@fairuz/contracts';
import { i18n } from '../../i18n/i18n.ts';

export interface ImageAttachResult {
  fileBase64: string;
  mimeType: ImageMimeType;
  width: number | null;
  height: number | null;
  previewUrl: string;
  fileName: string;
}

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/webp']);

/** Whether a file is a picture that a message can carry. */
export const isAttachableImage = (file: File) => ALLOWED_MIME_TYPES.has(file.type);

export async function readImageFile(file: File): Promise<ImageAttachResult> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    // Shown to the learner as is (error.message), so it is translated.
    throw new Error(i18n._(msg`Only PNG, JPEG, or WebP images are supported.`));
  }
  if (file.size > MAX_BYTES) {
    throw new Error(i18n._(msg`Image exceeds the 10 MB size limit.`));
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(i18n._(msg`Failed to read image file`)));
      }
    };
    reader.onerror = () => reject(new Error(i18n._(msg`Failed to read image file`)));
    reader.readAsDataURL(file);
  });

  const dimensions = await new Promise<{ width: number | null; height: number | null }>(
    (resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null });
      img.onerror = () => resolve({ width: null, height: null });
      img.src = dataUrl;
    },
  );

  const fileBase64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
  return {
    fileBase64,
    mimeType: file.type as ImageMimeType,
    width: dimensions.width,
    height: dimensions.height,
    previewUrl: dataUrl,
    fileName: file.name || 'image.png',
  };
}

export function extractImageFileFromDataTransfer(
  items: DataTransferItemList | null | undefined,
  files?: FileList | null,
): File | null {
  if (items) {
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
  }
  if (files && files.length > 0) {
    for (const file of Array.from(files)) {
      if (file.type.startsWith('image/')) {
        return file;
      }
    }
  }
  return null;
}
