import { foldText, getWords, nameKeys, pageLinkMarkdown, type PlaceOnPage } from 'fairuz';
import { z } from 'zod';
import type { Spots } from './arrange';
import * as words from './words';

/**
 * What a map holds: the ideas of a text, or its people, and how each connects to others. Its
 * texts are one line of Markdown with `$math$`. Where things stand on it follows from the book, and is
 * only saved once the learner has moved something. What they did on an idea is known by its topic.
 */
export interface Idea {
  /** Stays when the idea gets another name: the links go by it. */
  id: string;
  /** As the book calls it. */
  name: string;
  /** What it is, in one sentence. */
  gist: string;
  /** What quizzes call it, where that is not its name. */
  topic?: string;
  /** Where the text has it; the first is where it comes in. */
  places: Place[];
}

export interface Place {
  /** Left out when the tutor did not say which, and there are several. */
  fileId?: string;
  page: number;
  /** Left out when only the page is known. */
  passage?: PlaceOnPage;
}

/** Reads as one sentence: “Eigenvalue” “belongs to a nonzero” “Eigenvector”. There is one between two. */
export interface Link {
  from: string;
  to: string;
  says: string;
  /** The question it raises, in the learner's words. */
  ask?: string;
  /** Where the text makes the connection. */
  place?: Place;
}

export interface ConceptMap {
  ideas: Idea[];
  links: Link[];
  /** For a story: the page they have read up to. Nothing on the map is from after it. */
  upTo?: { fileId?: string; page: number };
  /** Only ever changed by the learner, so the tutor leaves it as it is. */
  arranged?: Arranged;
}
/** Beside a book there is less room, and what they arrange there holds only there. */
export interface Arranged {
  wide?: Spots;
  narrow?: Spots;
}

export const MOST_IDEAS = 80;
export const MOST_LINKS = 200;

// ─── What is saved ──────────────────────────────────────────────────────────────────────────────

const text = z.string().trim().min(1);
const share = z.number().min(0).max(1);
const PlaceSchema = z.object({
  fileId: text.optional().catch(undefined),
  page: z.number().int().positive(),
  passage: z
    .union([
      text,
      z.object({ x: share, y: share, width: share, height: share }),
      z.object({ picture: z.number().int().positive() }),
    ])
    .optional()
    .catch(undefined),
});
const listOf = <T>(schema: z.ZodType<T>) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((all) =>
      all.flatMap((one) => {
        const read = schema.safeParse(one);
        return read.success ? [read.data] : [];
      }),
    );
const IdeaSchema = z.object({
  id: text,
  name: text,
  gist: z.string().catch(''),
  topic: text.optional().catch(undefined),
  places: listOf(PlaceSchema),
});
const LinkSchema = z.object({
  from: text,
  to: text,
  says: text,
  ask: text.optional().catch(undefined),
  place: PlaceSchema.optional().catch(undefined),
});
const SpotsSchema = z
  .record(z.string(), z.object({ row: z.number().min(0), at: share }))
  .optional()
  .catch(undefined);
const MapSchema = z.object({
  ideas: listOf(IdeaSchema),
  links: listOf(LinkSchema),
  upTo: PlaceSchema.pick({ fileId: true, page: true }).optional().catch(undefined),
  arranged: z.object({ wide: SpotsSchema, narrow: SpotsSchema }).optional().catch(undefined),
});

/** The same for a link and one that goes the other way. */
export const pairOf = ({ from, to }: { from: string; to: string }): string =>
  [from, to].toSorted().join(' ');

/** What is saved of a map. What can't be read is left out, so that it takes nothing else along. */
export function mapIn(data: object | null): ConceptMap {
  const read = MapSchema.safeParse(data ?? {}).data;
  const { ideas, links, upTo, arranged } = read ?? { ideas: [], links: [] };
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  const between = new Map<string, Link>();
  for (const link of links) {
    if (link.from === link.to || !byId.has(link.from) || !byId.has(link.to)) continue;
    between.set(pairOf(link), link);
  }
  return withArranged(
    { ideas: [...byId.values()], links: [...between.values()], ...(upTo && { upTo }) },
    arranged,
  );
}

export function withArranged(map: ConceptMap, arranged: Arranged | undefined): ConceptMap {
  const { arranged: _, ...rest } = map;
  const { wide, narrow } = arranged ?? {};
  if (!wide && !narrow) return rest;
  return { ...rest, arranged: { ...(wide && { wide }), ...(narrow && { narrow }) } };
}

/** Of what is on a map only the arrangement is the learner's, so that is all that has to be kept. */
export const carryOver = (now: ConceptMap, _from: ConceptMap | null, to: ConceptMap | null) =>
  withArranged(mapIn(to), mapIn(now).arranged);

// ─── Names ──────────────────────────────────────────────────────────────────────────────────────

/** What quizzes, mistakes and chats on it go by. */
export const topicOf = ({ topic, name }: Idea): string => topic ?? name;

const FORMULA = /\$([^$\n]+)\$/g;
/** Commands that only say how letters look; of any other, such as `\lambda`, the name is kept. */
const LOOK_COMMAND =
  /\\(?:math(?:bf|bb|cal|frak|rm|sf|scr|it|tt|ring|normal)|bm|boldsymbol|text(?:bf|it|rm)?|operatorname|left|right|[,;:! ])/g;

/** Without LaTeX and Markdown, to be read aloud: `$\mathbf{F}^n$` is “F^n”. */
export const plainText = (text: string): string =>
  text
    .replace(FORMULA, (_formula, tex: string) =>
      tex.replace(LOOK_COMMAND, '').replace(/[\\{}]/g, ''),
    )
    .replaceAll('**', '')
    .trim();

/** As it is written, but for spaces and how a formula is typeset. */
const spelling = (name: string): string =>
  name
    .replace(FORMULA, (formula) => `$${plainText(formula).replace(/\s+/g, '')}$`)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
/** In a formula, capitals and signs tell things apart. */
const outsideFormulas = (name: string, change: (part: string) => string): string =>
  name
    .split(/(\$[^$]*\$)/)
    .map((part) => (part.startsWith('$') ? part : change(part)))
    .join('');
/** Without regard to which quotes, apostrophes and dashes it has, which models mix within one call. */
const inPlainSigns = (name: string): string =>
  outsideFormulas(spelling(name), (part) =>
    part
      .replace(/[«‹]\s/gu, '«')
      .replace(/\s[»›]/gu, '»')
      .replace(/[‘’‚‛ʼ′`´]/gu, "'")
      .replace(/[“”„‟«»‹›]/gu, '"')
      .replace(/[\p{Pd}−]+/gu, '-'),
  );
/** Without regard to capitals either. */
const inSmall = (name: string): string =>
  outsideFormulas(inPlainSigns(name), (part) => part.toLocaleLowerCase());
/** Capitals and signs are all that tells symbols apart: σ and Σ, C and C++, R^+ and R^-. */
const isSymbol = (name: string): boolean =>
  /^\$[^$\n]+\$$/.test(name.trim()) ||
  Array.from(plainText(name).replace(/[^\p{L}\p{N}]/gu, '')).length <= 2;

type Named = Pick<Idea, 'id' | 'name'>;
/**
 * `written`: the same name, though perhaps with other quotes or dashes. `like`: by another form, such
 * as the plural or without its accents. That can be another idea.
 */
export type Match = 'written' | 'capitals' | 'like';

const WAYS: readonly { by: Match; keysOf: (name: string) => readonly string[] }[] = [
  { by: 'written', keysOf: (name) => [spelling(name)] },
  { by: 'written', keysOf: (name) => [inPlainSigns(name)] },
  { by: 'capitals', keysOf: (name) => (isSymbol(name) ? [] : [inSmall(name)]) },
  {
    by: 'like',
    keysOf: (name) =>
      isSymbol(name) ? [] : [foldText(plainText(name)), ...nameKeys(plainText(name))],
  },
];

/**
 * Finds an idea by its name: as it is written, then without regard to capitals, and then by another
 * form of it, each only when no more than one idea goes by that. `within` leaves out the later ones.
 */
export function ideaFinder<One extends Named>(ideas: readonly One[]) {
  const known = WAYS.map((way) => ({
    ...way,
    ideasBy: Map.groupBy(
      ideas.flatMap((idea) => [...new Set(way.keysOf(idea.name))].map((key) => ({ key, idea }))),
      ({ key }) => key,
    ),
  }));
  return (name: string, within?: readonly Match[]): { idea: One; by: Match } | undefined => {
    for (const { by, keysOf, ideasBy } of known) {
      if (within && !within.includes(by)) continue;
      // What is looked for goes by its own form, and what is there by all of its forms.
      const found = keysOf(name)
        .slice(0, 2)
        .flatMap((key) => ideasBy.get(key) ?? [])
        .map(({ idea }) => idea);
      const [idea, ...more] = new Set(found);
      if (idea && more.length === 0) return { idea, by };
      if (idea) return undefined;
    }
    return undefined;
  };
}

/** The file that most of it is from. */
export function fileOf({ ideas }: Pick<ConceptMap, 'ideas'>): string | undefined {
  const counts = new Map<string, number>();
  for (const { places } of ideas) {
    const id = places[0]?.fileId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

// ─── In words ───────────────────────────────────────────────────────────────────────────────────

const pagesOf = (places: readonly Place[]): string => {
  const links = places.flatMap(({ fileId, page }) =>
    fileId ? [pageLinkMarkdown(fileId, page)] : [],
  );
  return links.length > 0 ? ` (${[...new Set(links)].join(', ')})` : '';
};

/** A link as the sentence it is, with the names of its two ideas in bold. */
export function sentenceOf(map: ConceptMap, { from, to, says }: Link): string {
  const name = (id: string) => map.ideas.find((idea) => idea.id === id)?.name ?? '';
  return `**${name(from)}** ${says} **${name(to)}**`;
}

/** For the tutor, and for people who copy it to a note. */
export function mapMarkdown(data: ConceptMap): string {
  const map = mapIn(data);
  const { say } = getWords();
  return [
    // A tutor in another chat has to know of it too.
    map.upTo
      ? say(words.nothingAfter, {
          page: map.upTo.fileId
            ? pageLinkMarkdown(map.upTo.fileId, map.upTo.page)
            : `p. ${map.upTo.page}`,
        })
      : '',
    map.ideas
      .map(({ name, gist, places }) => `- **${name}**${pagesOf(places)}${gist && `: ${gist}`}`)
      .join('\n'),
    map.links.length > 0 ? `## ${say(words.connections)}` : '',
    map.links
      .map((link) => `- ${sentenceOf(map, link)}${pagesOf(link.place ? [link.place] : [])}`)
      .join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
}
