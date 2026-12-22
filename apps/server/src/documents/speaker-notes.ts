import type { Element } from 'domhandler';
import { DomUtils } from 'htmlparser2';
import { unzipSync } from 'fflate';
import { posix } from 'node:path';
import { PLACE_ADDRESS } from '@fairuz/contracts';
import { elementsIn, localName, parseXml } from './source-document.ts';

export interface SpeakerNotes {
  /** How many slides there are, hidden ones too. */
  slideCount: number;
  /** In points. */
  slideWidth: number;
  /** By slide, from 0: the paragraphs of what the speaker wrote. Slides without any are left out. */
  notes: Map<number, string[]>;
}

const EMU_PER_POINT = 12_700;
/** The width of a slide when the file does not say, as in PowerPoint. */
const USUAL_WIDTH = 960;
/** More than any deck's text; its pictures and films are not unpacked. */
const MAX_UNZIPPED_BYTES = 200 * 1024 * 1024;

const isTextFile = (name: string): boolean =>
  /^ppt\/(?:presentation\.xml|_rels\/|slides\/_rels\/|notesSlides\/[^/]+\.xml$)/.test(name);

const named = (element: Element, name: string): Element[] =>
  elementsIn(element).filter((inner) => localName(inner) === name);

/** A paragraph's words, with the line breaks in it. */
function textOf(paragraph: Element): string {
  return elementsIn(paragraph)
    .map((element) => {
      const name = localName(element);
      return name === 't' ? DomUtils.textContent(element) : name === 'br' ? '\n' : '';
    })
    .join('')
    .trim();
}

/** What is said in the notes of a PowerPoint file (`.pptx`). */
export function readSpeakerNotes(pptx: Uint8Array): SpeakerNotes {
  let total = 0;
  const entries = unzipSync(pptx, {
    filter: ({ name, originalSize }) => {
      if (!isTextFile(name)) return false;
      total += originalSize;
      return total <= MAX_UNZIPPED_BYTES;
    },
  });
  const read = (path: string) => {
    const file = entries[path];
    return file ? elementsIn(parseXml(new TextDecoder().decode(file))) : [];
  };
  /** What a file refers to, by the id it uses for it or by its kind. */
  const relationsOf = (path: string) => {
    const { dir, base } = posix.parse(path);
    return read(`${dir}/_rels/${base}.rels`)
      .filter((element) => localName(element) === 'relationship')
      .map(({ attribs }) => ({
        id: attribs['Id'],
        type: attribs['Type'] ?? '',
        // An address with a slash in front starts from the top of the zip.
        path: posix.resolve(`/${dir}`, attribs['Target'] ?? '').slice(1),
      }));
  };

  const presentation = read('ppt/presentation.xml');
  const relations = relationsOf('ppt/presentation.xml');
  const slides = presentation
    .filter((element) => localName(element) === 'sldid')
    .map(({ attribs }) => relations.find(({ id }) => id === attribs['r:id'])?.path);
  const size = presentation.find((element) => localName(element) === 'sldsz');
  const notes = new Map<number, string[]>();
  for (const [index, slide] of slides.entries()) {
    const file = slide && relationsOf(slide).find(({ type }) => type.endsWith('/notesSlide'));
    if (!file) continue;
    // Beside the notes are a picture of the slide, its number, the date and the like.
    const body = read(file.path)
      .filter((element) => localName(element) === 'sp')
      .find((shape) => named(shape, 'ph').some(({ attribs }) => attribs['type'] === 'body'));
    const paragraphs = body ? named(body, 'p').map(textOf).filter(Boolean) : [];
    if (paragraphs.length > 0) notes.set(index, paragraphs);
  }
  const width = Number(size?.attribs['cx']) / EMU_PER_POINT;
  return { slideCount: slides.length, slideWidth: width > 0 ? width : USUAL_WIDTH, notes };
}

const escapeHtml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Where the notes of a slide start and end, once printed. */
export const notesFrom = (slide: number): string => `from-${slide}`;
export const notesTo = (slide: number): string => `to-${slide}`;

/**
 * An invisible box printed at the top. Chromium says where an `id` lies as if the page had no
 * margins; where the box and its two ids came to lie shows what to make of that.
 */
export const RULER = { address: `${PLACE_ADDRESS}ruler`, top: 'fairuz-top', end: 'fairuz-end' };

/** What is printed, and the `id`s in it whose place is looked up afterwards. */
export interface PrintableNotes {
  html: string;
  places: string[];
}

/** The notes as pages as wide as the slides: a new page for each slide, and more for long notes. */
export function printableNotes({ slideWidth, notes }: SpeakerNotes): PrintableNotes {
  // About the size of the small text on a slide.
  const text = slideWidth / 64;
  const style = `
@page { size: ${slideWidth}pt ${slideWidth}pt; margin: 0; }
html, body { margin: 0; }
body { font: ${text}pt/1.45 'Liberation Sans', Carlito, Arial, sans-serif; color: #292524; }
section { break-before: page; padding: ${text * 1.4}pt ${text * 2.5}pt ${text * 0.8}pt; background: #fafaf9; border-top: 0.75pt solid #d6d3d1; }
section:first-child { break-before: auto; }
p { margin: 0 0 0.6em; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; text-align: start; }
`;
  const sections = [...notes].map(([slide, paragraphs]) => {
    const body = paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('');
    return `<section id="${notesFrom(slide)}">${body}</section><div id="${notesTo(slide)}"></div>`;
  });
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body>${sections.join('')}</body></html>`,
    places: [...notes.keys()].flatMap((slide) => [notesFrom(slide), notesTo(slide)]),
  };
}
