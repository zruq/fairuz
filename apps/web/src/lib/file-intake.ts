import { type ResourceKind, webAddressIn } from '@fairuz/contracts';

/** A file the learner chose or dropped, or one from a folder or zip that they did. */
export interface IncomingFile {
  file: File;
  /** The folders it lay in, outermost first, a zip counting as one. */
  folders: string[];
}

export interface Picture {
  id: string;
  file: File;
  /** Quarter turns clockwise. */
  turns: number;
}

interface ItemBase {
  id: string;
  title: string;
  /** The learner wrote it. */
  titleIsOwn?: boolean;
  /** Why it could not be added, the last time. */
  error: string | null;
}

/** One that becomes a document by itself. */
export interface FileItem extends ItemBase {
  kind: Exclude<ResourceKind, 'images' | 'web'>;
  file: File;
  /** Those it lay in, outermost first. */
  folders: string[];
}

/** A page on the web, or a file there: which of the two is known once it is fetched. */
export interface WebItem extends ItemBase {
  kind: 'web';
  address: string;
}

export interface PicturesItem extends ItemBase {
  kind: 'images';
  pictures: Picture[];
  /** Those the pictures lay in, outermost first; empty when they came on their own. */
  folders: string[];
  /** Each picture becomes a document of its own, under its file name. */
  separate: boolean;
}

/** What the window lists: each one becomes a document in the project. */
export type IntakeItem = FileItem | PicturesItem | WebItem;

type FileKind = FileItem['kind'] | 'picture' | 'zip' | 'other';

const PICTURE_NAME = /\.(?:jpe?g|jfif|png|webp|gif|bmp|hei[cf]|avif)$/i;
const PICTURE_TYPE = /^image\/(?:jpeg|png|webp|gif|bmp|hei[cf]|avif)$/;
/** Kinds told apart by the end of the name: systems disagree on their types. */
const NAMED_KINDS: ReadonlyArray<[RegExp, FileKind]> = [
  [/\.pdf$/i, 'pdf'],
  [/\.epub$/i, 'epub'],
  [/\.(?:md|markdown)$/i, 'markdown'],
  [/\.txt$/i, 'text'],
  [/\.(?:pp[st]x?|pptm|odp)$/i, 'slides'],
  [/\.(?:doc[xm]?|odt|rtf)$/i, 'word'],
  [/\.(?:csv|tsv|xls[xm]?|ods)$/i, 'table'],
  [/\.zip$/i, 'zip'],
];
/** For the file picker. Some systems do not know the type of a HEIC photo, hence its name. */
export const ACCEPTED_FILES =
  '.pdf,.epub,.md,.markdown,.txt,.pptx,.ppsx,.pptm,.ppt,.pps,.odp,.docx,.docm,.doc,.odt,.rtf,.csv,.tsv,.xlsx,.xlsm,.xls,.ods,.zip,.heic,.heif,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif';

/** Opened with LibreOffice, which is not on every computer. */
export const needsOffice = (item: IntakeItem): boolean =>
  item.kind === 'slides' ||
  item.kind === 'word' ||
  // Fairuz reads the other tables itself.
  (item.kind === 'table' && /\.(?:xls|ods)$/i.test(item.file.name));

export function fileKind({ name, type }: Pick<File, 'name' | 'type'>): FileKind {
  const named = NAMED_KINDS.find(([ending]) => ending.test(name));
  if (named) return named[1];
  if (type === 'application/pdf') return 'pdf';
  if (/^application\/(?:x-)?zip/.test(type)) return 'zip';
  if (PICTURE_NAME.test(name) || PICTURE_TYPE.test(type)) return 'picture';
  return 'other';
}

/** Files that systems leave in folders and zips, which the learner never sees. */
export function isClutter(path: string): boolean {
  return path
    .split('/')
    .some((part) => /^(?:\.|~\$|(?:__MACOSX|Thumbs\.db|desktop\.ini)$)/i.test(part));
}

/** “IMG_2” before “IMG_10”. */
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function withoutExtension(name: string): string {
  return name.replace(/(?<=.)\.[^.]+$/, '');
}

function sortKey({ file, folders }: IncomingFile): string {
  return [...folders, file.name].join('/');
}

/** The rows for these files, and the names of those that cannot be added. */
export function sortIncoming(
  files: readonly IncomingFile[],
  /** What to call pictures that came without a folder, from when the first was taken. */
  nameLoosePictures: (taken: number) => string,
): { items: IntakeItem[]; skipped: string[] } {
  const items: IntakeItem[] = [];
  const skipped: string[] = [];
  const groups = new Map<string, PicturesItem>();
  const base = () => ({ id: crypto.randomUUID(), error: null });

  for (const { file, folders } of [...files].sort((a, b) =>
    byName.compare(sortKey(a), sortKey(b)),
  )) {
    const kind = fileKind(file);
    if (kind === 'picture') {
      const picture = { id: crypto.randomUUID(), file, turns: 0 };
      const key = folders.join('/');
      const group = groups.get(key);
      if (group) {
        group.pictures.push(picture);
        continue;
      }
      const created: PicturesItem = {
        ...base(),
        kind: 'images',
        title: folders.at(-1) ?? '',
        pictures: [picture],
        folders,
        separate: false,
      };
      groups.set(key, created);
      items.push(created);
    } else if (kind === 'zip' || kind === 'other') {
      skipped.push(file.name);
    } else {
      items.push({ ...base(), kind, title: withoutExtension(file.name), file, folders });
    }
  }

  for (const group of groups.values()) {
    const [first] = group.pictures;
    if (!first) continue;
    // One picture has a name of its own, and a folder with one says more about the rest.
    if (group.pictures.length === 1) group.title = withoutExtension(first.file.name);
    else group.title ||= nameLoosePictures(first.file.lastModified);
  }
  return { items, skipped };
}

/**
 * More files for a window that has some. Pictures without a folder join the ones already there:
 * people take them from the phone in several goes.
 */
export function addItems(
  current: readonly IntakeItem[],
  added: readonly IntakeItem[],
  nameLoosePictures: (taken: number) => string,
): IntakeItem[] {
  const isLoose = (item: IntakeItem): item is PicturesItem =>
    item.kind === 'images' && item.folders.length === 0;
  const target = current.find(isLoose);
  const joining = target ? added.find(isLoose) : undefined;
  if (!target || !joining) return [...current, ...added];

  const [only] = target.pictures;
  const named =
    target.pictures.length !== 1 || !only || target.title !== withoutExtension(only.file.name);
  const joined: PicturesItem = {
    ...target,
    title: named || !only ? target.title : nameLoosePictures(only.file.lastModified),
    error: null,
    pictures: [...target.pictures, ...joining.pictures],
  };
  return [
    ...current.map((item) => (item === target ? joined : item)),
    ...added.filter((item) => item !== joining),
  ];
}

/** A row for a web address. The page's own title is used unless the learner writes one. */
export function webItem(address: string): WebItem {
  return { id: crypto.randomUUID(), kind: 'web', title: '', error: null, address };
}

/** A name for a page not opened yet, from its address: “Kant metaphysics”. */
export function nameOfAddress(address: string): string {
  const { hostname, pathname } = new URL(address);
  const last = pathname
    .split('/')
    .filter((part) => part && !/^(?:index|default)\.\w+$/i.test(part))
    .at(-1);
  let name = last ?? '';
  try {
    name = decodeURIComponent(name);
  } catch {
    // It has a percent sign that means just that.
  }
  name = name
    .replace(/\.(?:html?|php|aspx?|pdf)$/i, '')
    .replace(/[-_+\s]+/g, ' ')
    .trim();
  // Numbers and codes say less than the site does.
  if (!/\p{L}{3}/u.test(name)) return hostname.replace(/^www\./, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** What a project is called after its documents. Empty when none has a name: photos have numbers. */
export function nameFrom(items: readonly IntakeItem[]): string {
  const names = items.map((item) => {
    if (item.kind === 'images') return item.folders.at(-1);
    return item.title || (item.kind === 'web' ? nameOfAddress(item.address) : null);
  });
  return names.find(Boolean) ?? '';
}

/** The web addresses in a text that is nothing else, one or several; empty for any other text. */
export function addressesIn(text: string): string[] {
  const parts = text.split(/\s+/).filter(Boolean);
  const found = parts.map(webAddressIn);
  return found.every((address) => address !== null) ? [...new Set(found)] : [];
}

/** The documents to add: pictures kept apart are one each. */
export function splitSeparate(items: readonly IntakeItem[]): IntakeItem[] {
  return items.flatMap((item) => {
    if (item.kind !== 'images' || !item.separate || item.pictures.length < 2) return [item];
    return item.pictures.map((picture) => ({
      ...item,
      id: picture.id,
      title: withoutExtension(picture.file.name),
      titleIsOwn: false,
      pictures: [picture],
      separate: false,
    }));
  });
}
