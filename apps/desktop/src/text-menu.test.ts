import { TextMenuSchema } from '@fairuz/contracts';
import type { EditFlags, WebContents, WebFrameMain } from 'electron';
import { expect, it } from 'vite-plus/test';
import { textMenuAt } from './text-menu.ts';

const mainFrame = {} as WebFrameMain;
const page = (zoom = 1) =>
  ({ mainFrame, getZoomFactor: () => zoom }) as Pick<WebContents, 'mainFrame' | 'getZoomFactor'>;
const editFlags = {
  canCut: true,
  canCopy: true,
  canPaste: true,
  canSelectAll: true,
} as EditFlags;
const click = {
  misspelledWord: 'wordl',
  dictionarySuggestions: ['world', 'word'],
  editFlags,
  selectionText: 'wordl',
  linkURL: '',
  srcURL: '',
  mediaType: 'none' as const,
  hasImageContents: false,
  isEditable: true,
  frame: mainFrame,
  menuSourceType: 'mouse' as const,
  x: 300,
  y: 150,
};

it('tells the window which word it is, what it may be, what can be done, and where', () => {
  const menu = textMenuAt(click, page());
  expect(menu).toEqual({
    misspelling: { word: 'wordl', suggestions: ['world', 'word'] },
    link: null,
    picture: null,
    isField: true,
    can: ['cut', 'copy', 'paste', 'selectAll'],
    x: 300,
    y: 150,
    isByKeyboard: false,
  });
  expect(TextMenuSchema.parse(menu)).toEqual(menu);
  expect(textMenuAt({ ...click, menuSourceType: 'keyboard' }, page())?.isByKeyboard).toBe(true);
});

it('counts in the pixels of a page that is zoomed', () => {
  expect(textMenuAt(click, page(1.5))).toMatchObject({ x: 200, y: 100 });
});

it('opens in a field with nothing selected, for pasting', () => {
  const flags = { ...editFlags, canCut: false, canCopy: false };
  const empty = { ...click, misspelledWord: '', selectionText: '', editFlags: flags };
  expect(textMenuAt(empty, page())).toMatchObject({
    misspelling: null,
    isField: true,
    can: ['paste', 'selectAll'],
  });
});

it('only copies words that are not in a field', () => {
  const words = { ...click, misspelledWord: '', isEditable: false };
  expect(textMenuAt(words, page())).toMatchObject({ isField: false, can: ['copy'] });
  expect(textMenuAt({ ...words, selectionText: ' \n' }, page())).toMatchObject({ can: [] });
});

it('knows a link to a web page, in a field too, and no other link', () => {
  const link = {
    ...click,
    misspelledWord: '',
    selectionText: '',
    linkURL: 'https://example.org/a',
  };
  expect(textMenuAt(link, page())).toMatchObject({ link: 'https://example.org/a', isField: true });
  const outside = { ...link, isEditable: false };
  expect(textMenuAt(outside, page())).toMatchObject({ link: 'https://example.org/a', can: [] });
  for (const linkURL of ['fairuz://app/#/settings', 'file:///etc/hosts', 'javascript:alert(1)'])
    expect(textMenuAt({ ...outside, linkURL }, page())).toMatchObject({ link: null });
});

it('knows a picture, once it is there', () => {
  const srcURL = 'http://127.0.0.1:4000/drawings/1';
  const picture = {
    ...click,
    misspelledWord: '',
    selectionText: '',
    isEditable: false,
    mediaType: 'image' as const,
    hasImageContents: true,
    srcURL,
  };
  expect(textMenuAt(picture, page())).toMatchObject({ picture: srcURL, link: null, can: [] });
  expect(textMenuAt({ ...picture, hasImageContents: false }, page())?.picture).toBeNull();
  expect(textMenuAt({ ...picture, mediaType: 'video' }, page())?.picture).toBeNull();
});

it('tells where the click was with nothing there, since plugins may do something with the word', () => {
  const nothing = { ...click, misspelledWord: '', selectionText: '', isEditable: false };
  const menu = textMenuAt(nothing, page());
  expect(menu).toEqual({
    misspelling: null,
    link: null,
    picture: null,
    isField: false,
    can: [],
    x: 300,
    y: 150,
    isByKeyboard: false,
  });
});

it('stays out of the frames of files', () => {
  expect(textMenuAt({ ...click, frame: {} as WebFrameMain }, page())).toBeNull();
  expect(textMenuAt({ ...click, frame: null }, page())).toBeNull();
});
