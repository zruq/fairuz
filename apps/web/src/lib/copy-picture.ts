/** The clipboard takes pictures as PNG only. */
async function asPng(picture: Blob): Promise<Blob> {
  if (picture.type === 'image/png') return picture;
  const url = URL.createObjectURL(picture);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')?.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('Nothing drawn'))));
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Copies the picture at `src`, whole, also when it is no longer shown: a preview closes as soon as
 * the pointer leaves it. Only the picture, where the browser's own way of copying one adds its
 * address, which on the local server has the key of the session in it.
 */
export async function copyPicture(src: string): Promise<void> {
  const answer = await fetch(src);
  if (!answer.ok) throw new Error(`No picture: ${answer.status}`);
  const png = await asPng(await answer.blob());
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
