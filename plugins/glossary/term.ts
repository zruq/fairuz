import { nameKeys, pageLinkMarkdown, type PlaceOnPage } from 'fairuz';
import { z } from 'zod';

/**
 * What a glossary holds: the terms of a text, and what each means there. Their texts are one
 * line of Markdown with `$math$`, and name the glossary's other terms as `[[vector]]`, or
 * `[[vector|vectors]]` when they read otherwise there.
 */
export interface Term {
  /** Stays when the term is changed, so that something else can point at it. */
  id: string;
  /** The word as the book writes it. */
  term: string;
  /** What a term that is a formula is found and sorted by: `$\mathbf{F}^n$` is “F^n”. */
  plain?: string;
  /** Its other names, also in the learner's own language. */
  also: string[];
  meaning: string;
  /** It at work, each in a sentence. */
  example: string[];
  /** Where readers go wrong: its everyday meaning, the idea next to it, a limit they overlook. */
  notThis: string[];
  /** Where the text gives it that meaning. That passage is shown to the learner. */
  source?: TermSource;
  /** The part of the book that is in, by its own name. */
  section?: string;
}

export interface TermSource {
  /** Left out when the tutor did not say which, and there are several. */
  fileId?: string;
  page: number;
  /** Left out when only the page is known. */
  passage?: PlaceOnPage;
}

export interface Glossary {
  terms: Term[];
}

export const MOST_TERMS = 800;

// ─── What is saved ──────────────────────────────────────────────────────────────────────────────

const texts = z.array(z.string()).catch([]);
const share = z.number().min(0).max(1);
const PlaceSchema = z.union([
  z.string().trim().min(1),
  z.object({ x: share, y: share, width: share, height: share }),
  z.object({ picture: z.number().int().positive() }),
]);

const TermSchema = z.object({
  id: z.string().min(1),
  term: z.string().min(1),
  plain: z.string().min(1).optional().catch(undefined),
  also: texts,
  meaning: z.string().min(1),
  example: texts,
  notThis: texts,
  source: z
    .object({
      fileId: z.string().min(1).optional().catch(undefined),
      page: z.number().int().positive(),
      passage: PlaceSchema.optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  section: z.string().min(1).optional().catch(undefined),
});

/** The terms of an item. What is no term is left out, so that it takes none of the others along. */
export function termsIn(data: object | null): Term[] {
  const { terms } = z.object({ terms: z.array(z.unknown()) }).safeParse(data).data ?? { terms: [] };
  return terms.flatMap((term) => {
    const read = TermSchema.safeParse(term);
    return read.success ? [read.data] : [];
  });
}

// ─── Links between terms ────────────────────────────────────────────────────────────────────────

/** Formulas and code are left alone: `$[[1, 2], [3, 4]]$` is a matrix. */
const TERM_LINK =
  /\$[^$\n]+\$|`[^`\n]+`|\[\[((?:\$[^$\n]+\$|[^[\]|\n])+)(?:\|((?:\$[^$\n]+\$|[^[\]\n])+))?\]\]/g;

export type TermTextPart = string | { term: string; label: string };

/** A text of a glossary, cut where it uses another term. */
export function termTextParts(text: string): TermTextPart[] {
  const parts: TermTextPart[] = [];
  let from = 0;
  for (const { 0: link, 1: term, 2: label, index } of text.matchAll(TERM_LINK)) {
    if (term === undefined) continue;
    if (index > from) parts.push(text.slice(from, index));
    parts.push({ term: term.trim(), label: (label ?? term).trim() });
    from = index + link.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/** The text as it reads, without its links to other terms. */
export const withoutTermLinks = (text: string): string =>
  termTextParts(text)
    .map((part) => (typeof part === 'string' ? part : part.label))
    .join('');

/** All that is said of a term, in the order it is read. */
export const textsOf = ({
  meaning,
  example,
  notThis,
}: Pick<Term, 'meaning' | 'example' | 'notThis'>): string[] => [meaning, ...example, ...notThis];

/** A link to a term, as it is written. */
const termLink = (term: string, label: string): string =>
  term === label ? `[[${term}]]` : `[[${term}|${label}]]`;

export const withTexts = (term: Term, change: (text: string) => string): Term => ({
  ...term,
  meaning: change(term.meaning),
  example: term.example.map(change),
  notThis: term.notThis.map(change),
});

// ─── Names ──────────────────────────────────────────────────────────────────────────────────────

const FORMULA = /\$([^$\n]+)\$/g;
/** Commands that only say how letters look; of any other, such as `\lambda`, the name is kept. */
const LOOK_COMMAND =
  /\\(?:math(?:bf|bb|cal|frak|rm|sf|scr|it|tt|ring|normal)|bm|boldsymbol|text(?:bf|it|rm)?|operatorname|left|right|[,;:! ])/g;

/** A name without its LaTeX: `$\mathbf{F}^n$` is “F^n”. */
export const plainName = (name: string): string =>
  name
    .replace(FORMULA, (_formula, tex: string) =>
      tex.replace(LOOK_COMMAND, '').replace(/[\\{}]/g, ''),
    )
    .trim();

/** What a term is found, sorted and read aloud by. */
export const termName = ({ term, plain }: Pick<Term, 'term' | 'plain'>): string =>
  plain ?? plainName(term);

/**
 * Symbols are compared letter by letter, with their capitals: F is one thing and f another, while
 * how a formula is spaced, or how bold it is, depends on who typeset it.
 */
const symbolKey = (name: string): string => name.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const SYMBOL_MAX = 2;
const isSymbol = (name: string): boolean =>
  /^\$[^$\n]+\$$/.test(name.trim()) || Array.from(symbolKey(plainName(name))).length <= SYMBOL_MAX;

type Named = Pick<Term, 'term' | 'plain' | 'also'>;

/** Finds terms by a name of theirs, as another term writes it: “Vector spaces” too. */
export function termFinder<One extends Named>(
  terms: readonly One[],
): (name: string) => One | undefined {
  const symbols = new Map<string, One>();
  const names = new Map<string, One>();
  const add = (term: One, name: string) => {
    const plain = plainName(name);
    const [keys, known] = isSymbol(name)
      ? [[symbolKey(plain)].filter(Boolean), symbols]
      : [nameKeys(plain), names];
    for (const key of keys) if (!known.has(key)) known.set(key, term);
  };
  // The names of all before the other names of any: “linear space” may be a term of its own.
  for (const term of terms) {
    add(term, term.term);
    if (term.plain) add(term, term.plain);
  }
  for (const term of terms) for (const other of term.also) add(term, other);

  return (name) => {
    const plain = plainName(name);
    const [key = ''] = nameKeys(plain);
    return symbols.get(symbolKey(plain)) ?? names.get(key);
  };
}

/** Keeps links working to a term of `before` that goes by another name now. */
export function relinkTerms(before: readonly Term[], after: readonly Term[]): Term[] {
  const was = termFinder(before);
  const now = termFinder(after);
  const byId = new Map(after.map((term) => [term.id, term]));
  const relink = withLinks((name) => {
    const to = now(name) ? undefined : byId.get(was(name)?.id ?? '');
    return to?.term ?? name;
  });
  return after.map((term) => withTexts(term, relink));
}

/** Changes which terms a text links to, and leaves how it reads. */
export const withLinks =
  (targetOf: (name: string) => string) =>
  (text: string): string =>
    termTextParts(text)
      .map((part) => (typeof part === 'string' ? part : termLink(targetOf(part.term), part.label)))
      .join('');

/**
 * Models name a formula in a link as they would type it. `[[F^n]]` becomes the formula the term is,
 * so that it is drawn as one.
 */
export function linkFormulas(terms: readonly Term[]): Term[] {
  const find = termFinder(terms);
  const formulaOf = (name: string): string | undefined => {
    const term = name.includes('$') ? undefined : find(name);
    if (!term?.term.includes('$')) return undefined;
    // Not for its other names, or for more than one of it: “$n$-tuple” is not how “n-tuples” reads.
    const isIt = [plainName(term.term), termName(term)].some(
      (n) => symbolKey(n) === symbolKey(name),
    );
    return isIt ? term.term : undefined;
  };
  const relink = (text: string) =>
    text.replace(TERM_LINK, (link, name?: string, label?: string) => {
      const formula = name && !label ? formulaOf(name) : undefined;
      return formula ? `[[${formula}]]` : link;
    });
  return terms.map((term) => withTexts(term, relink));
}

/** Gives the terms that have none an id made from their name, and never the same one twice. */
export function withIds(terms: readonly (Omit<Term, 'id'> & { id?: string })[]): Term[] {
  const given = new Set(terms.map(({ id }) => id));
  const taken = new Set<string>();
  return terms.map((term) => {
    const wanted = term.id ?? (nameKeys(termName(term))[0]?.replaceAll(' ', '-') || 'term');
    let id = wanted;
    for (let n = 2; taken.has(id) || (id !== term.id && given.has(id)); n++) id = `${wanted}-${n}`;
    taken.add(id);
    return { ...term, id };
  });
}

// ─── The order of the book ──────────────────────────────────────────────────────────────────────

/** The terms as the pages bring them in. One without a page stays after the one before it. */
export function inBookOrder(terms: readonly Term[]): Term[] {
  const files: (string | undefined)[] = [];
  let place = { file: -1, page: 0 };
  const placed = terms.map((term) => {
    if (term.source) {
      const { fileId, page } = term.source;
      if (!files.includes(fileId)) files.push(fileId);
      place = { file: files.indexOf(fileId), page };
    }
    return { term, ...place };
  });
  return placed.sort((a, b) => a.file - b.file || a.page - b.page).map(({ term }) => term);
}

export interface Group {
  /** Null for terms that name no section. */
  title: string | null;
  terms: Term[];
}

/** The terms by the section of the book they come from, both in the book's order. */
export function sectionsOf(terms: readonly Term[]): Group[] {
  const sections = new Map<string | null, Term[]>();
  for (const term of inBookOrder(terms)) {
    const title = term.section ?? null;
    const section = sections.get(title);
    if (section) section.push(term);
    else sections.set(title, [term]);
  }
  return [...sections].map(([title, all]) => ({ title, terms: all }));
}

// ─── In words ───────────────────────────────────────────────────────────────────────────────────

const PUNCTUATED = /[.!?؟。…:;][)"'”»]*$/u;

/** A term as a paragraph of Markdown, without the page it comes from. */
export function termMarkdown(term: Term): string {
  const names = term.also.length > 0 ? ` (${term.also.join(', ')})` : '';
  const said = textsOf(term)
    .map(withoutTermLinks)
    .map((text) => (PUNCTUATED.test(text) ? text : `${text}.`));
  return `**${term.term}**${names}: ${said.join(' ')}`;
}

/** A glossary as Markdown, one paragraph for each term, for the tutor and for a note. */
export const glossaryMarkdown = (glossary: Glossary): string =>
  sectionsOf(termsIn(glossary))
    .flatMap(({ title, terms }) => [
      ...(title ? [`### ${title}`] : []),
      ...terms.map((term) => {
        const { fileId, page } = term.source ?? {};
        const link = fileId && page ? ` ${pageLinkMarkdown(fileId, page)}` : '';
        return termMarkdown(term) + link;
      }),
    ])
    .join('\n\n');
