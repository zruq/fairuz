/** The beginning of a text that is too long. Never ends in the middle of a letter that is two characters. */
export const cutTo = (text: string, longest: number, mark = '…'): string =>
  text.length > longest ? `${text.slice(0, longest).replace(/[\ud800-\udbff]$/, '')}${mark}` : text;
