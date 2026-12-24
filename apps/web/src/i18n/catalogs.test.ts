import { parsePoFile } from '@lingui/format-po';
import { parse, type Token } from '@messageformat/parser';
import { describe, expect, it } from 'vite-plus/test';

/**
 * Guards the committed translation catalogs. Translators edit `fr.po` / `ar.po` by hand or in a
 * PO editor; these checks catch a broken placeholder or plural before it reaches the UI.
 */
const SOURCE_LOCALE = 'en';
const TARGET_LOCALES = ['fr', 'ar'] as const;

const rawCatalogs = import.meta.glob<string>('../locales/*.po', {
  query: '?raw',
  import: 'default',
  eager: true,
});

interface Entry {
  key: string;
  msgid: string;
  msgstr: string;
}

function readCatalog(locale: string): Map<string, Entry> {
  const raw = rawCatalogs[`../locales/${locale}.po`];
  if (raw === undefined) throw new Error(`Missing catalog src/locales/${locale}.po`);
  const entries = new Map<string, Entry>();
  for (const item of parsePoFile(raw).items) {
    if (item.obsolete) continue;
    const key = item.msgctxt ? `${item.msgctxt}\u0004${item.msgid}` : item.msgid;
    entries.set(key, { key, msgid: item.msgid, msgstr: item.msgstr.join('') });
  }
  return entries;
}

function cardinalCategories(locale: string) {
  return new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
}

/** Parses ICU MessageFormat, rejecting plural keys the locale does not have (e.g. `two` in fr). */
function parseMessage(message: string, locale: string): Token[] {
  return parse(message, { cardinal: cardinalCategories(locale) });
}

interface Shape {
  args: Set<string>;
  plurals: Array<{ arg: string; keys: Set<string> }>;
}

function shapeOf(tokens: Token[], shape: Shape = { args: new Set(), plurals: [] }): Shape {
  for (const token of tokens) {
    switch (token.type) {
      case 'argument':
      case 'function':
        shape.args.add(token.arg);
        break;
      case 'plural':
      case 'select':
      case 'selectordinal':
        shape.args.add(token.arg);
        if (token.type === 'plural') {
          shape.plurals.push({ arg: token.arg, keys: new Set(token.cases.map((c) => c.key)) });
        }
        for (const c of token.cases) shapeOf(c.tokens, shape);
        break;
      default:
        break;
    }
  }
  return shape;
}

/** Lingui rich-text tags (`<0>…</0>`, `<1/>`) with counts, independent of their order. */
function tagsOf(message: string): string[] {
  return [...message.matchAll(/<\/?\d+\s*\/?>/g)].map((m) => m[0].replace(/\s/g, '')).sort();
}

const source = readCatalog(SOURCE_LOCALE);

it('has notes for translators, and no code of ours among them', () => {
  // What stands between the tags of a `<Trans>` as a call goes in whole.
  const notes = Object.values(rawCatalogs).flatMap((raw) => raw.match(/^#\. .+$/gm) ?? []);
  expect(notes.length).toBeGreaterThan(0);
  expect(notes.filter((note) => note.length > 400)).toEqual([]);
});

describe('translation catalogs', () => {
  it('has a non-empty source catalog of valid ICU messages', () => {
    expect(source.size).toBeGreaterThan(0);
    for (const entry of source.values()) {
      expect(() => parseMessage(entry.msgid, SOURCE_LOCALE), entry.msgid).not.toThrow();
    }
  });

  describe.each(TARGET_LOCALES)('%s', (locale) => {
    const target = readCatalog(locale);

    it('has exactly the source messages (run `pnpm i18n:extract`)', () => {
      expect([...target.keys()].sort()).toEqual([...source.keys()].sort());
    });

    it('translates every message', () => {
      const untranslated = [...target.values()].filter((e) => !e.msgstr.trim()).map((e) => e.msgid);
      expect(untranslated).toEqual([]);
    });

    it('keeps the placeholders, plurals and tags of the source', () => {
      for (const entry of target.values()) {
        if (!entry.msgstr) continue;
        let translated: Token[] = [];
        expect(() => {
          translated = parseMessage(entry.msgstr, locale);
        }, `${locale}: ${entry.msgstr}`).not.toThrow();

        const want = shapeOf(parseMessage(entry.msgid, SOURCE_LOCALE));
        const got = shapeOf(translated);
        expect([...got.args].sort(), `${locale}: ${entry.msgid}`).toEqual([...want.args].sort());
        expect(tagsOf(entry.msgstr), `${locale}: ${entry.msgid}`).toEqual(tagsOf(entry.msgid));

        for (const plural of got.plurals) {
          expect(plural.keys.has('other'), `${locale} plural needs "other": ${entry.msgstr}`).toBe(
            true,
          );
        }
        expect(got.plurals.length, `${locale}: ${entry.msgid}`).toBe(want.plurals.length);
      }
    });
  });
});
