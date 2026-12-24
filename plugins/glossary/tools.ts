import {
  checkPassages,
  getFiles,
  getItems,
  getItemWithData,
  type PlaceOnPage,
  type ToolCore,
} from 'fairuz';
import { z } from 'zod';
import {
  type Glossary,
  linkFormulas,
  MOST_TERMS,
  relinkTerms,
  type Term,
  termFinder,
  termName,
  type TermSource,
  termsIn,
  withIds,
} from './term';

/** What the tutor does with glossaries: it writes one, changes single terms, and reads them. */

const kind = 'glossary';
const TITLE_MAX_CHARS = 160;
/** What an answer has room for, with what else is in it. */
const PART_CHARS = 90_000;

// ─── What models send ───────────────────────────────────────────────────────────────────────────

/** They sometimes send a list or an object as JSON text. */
function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

const text = z.string().trim().min(1);
/** They leave out what does not apply, or send it empty. */
const optionalText = text.optional().catch(undefined);
const isText = (value: unknown): value is string => typeof value === 'string';

/** A list of one as a text, and a longer one sometimes as JSON. */
const TextsSchema = z.preprocess(
  (value) => {
    if (!isText(value)) return value;
    const list = parsed(value);
    // `[1, 2]` can be an example itself.
    return Array.isArray(list) && list.some(isText) ? list : [value];
  },
  z
    .array(z.unknown())
    // Nothing to read in it is a mistake, and not the same as a list of none.
    .refine((list) => list.length === 0 || list.some(isText))
    .transform((list) =>
      list
        .filter(isText)
        .map((one) => one.trim())
        .filter(Boolean),
    ),
);
/** An empty one takes out what is there, which is not the same as none. */
const optionalTexts = TextsSchema.optional().catch(undefined);

const share = z.coerce.number().min(0).max(1);
const length = z.coerce.number().positive().max(1);
const AreaSchema = z.preprocess(
  parsed,
  z.object({ x: share, y: share, width: length, height: length }),
);
/** “p. 12” and “12-13” begin on page 12. */
const PageSchema = z.preprocess(
  (page) => (isText(page) ? /\d+/.exec(page)?.[0] : page),
  z.coerce.number().int().positive(),
);
/** With the names that other tools have for the same, which models write here too. */
const SourceSchema = z.object({
  resourceId: optionalText,
  page: PageSchema.optional().catch(undefined),
  pageNum: PageSchema.optional().catch(undefined),
  passage: optionalText,
  firstWords: optionalText,
  lastWords: optionalText,
  area: AreaSchema.optional().catch(undefined),
  bbox: AreaSchema.optional().catch(undefined),
  picture: z.coerce.number().int().positive().optional().catch(undefined),
});

const SentTermSchema = z.object({
  id: optionalText,
  term: text,
  plain: optionalText,
  also: optionalTexts,
  /** Without one, a term that is there keeps it and all else that is not sent. */
  meaning: optionalText,
  example: optionalTexts,
  notThis: optionalTexts,
  /** Read by itself: one that says nothing must not go unnoticed. */
  source: z.preprocess(parsed, z.unknown()),
  section: optionalText,
});

const SaveSchema = z
  .object({
    itemId: optionalText,
    title: text
      .transform((title) => title.slice(0, TITLE_MAX_CHARS).trim())
      .optional()
      .catch(undefined),
    terms: z.preprocess(parsed, z.array(SentTermSchema)).default([]),
    remove: z.preprocess(parsed, z.array(text)).default([]),
  })
  .refine(({ terms, remove }) => terms.length + remove.length > 0, 'There is nothing to change.');

const ReadSchema = z.object({
  itemId: text,
  terms: z.preprocess(parsed, z.array(text)).default([]),
  from: z.coerce.number().int().nonnegative().default(0).catch(0),
});

type SentTerm = Omit<z.infer<typeof SentTermSchema>, 'source'> & { source?: TermSource };

/** Words are exact, an area is not. */
const placeOf = ({
  firstWords,
  lastWords,
  passage = firstWords && [firstWords, lastWords].filter(Boolean).join(' … '),
  picture,
  bbox,
  area = bbox,
}: z.infer<typeof SourceSchema>): PlaceOnPage | undefined =>
  passage ?? (picture ? { picture } : area);

const isNothing = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (typeof value === 'object' && Object.keys(value).length === 0);

/** The term, and whether it came with a source that names no page. */
function sentTerm(
  { source, ...term }: z.infer<typeof SentTermSchema>,
  onlyFile: string | undefined,
): { term: SentTerm; hasLostSource: boolean } {
  if (isNothing(source)) return { term, hasLostSource: false };
  const read = SourceSchema.safeParse(source).data;
  const page = read?.page ?? read?.pageNum;
  if (!read || !page) return { term, hasLostSource: true };
  const fileId = read.resourceId ?? onlyFile;
  const passage = placeOf(read);
  return {
    term: { ...term, source: { ...(fileId && { fileId }), page, ...(passage && { passage }) } },
    hasLostSource: false,
  };
}

// ─── Changing the terms ─────────────────────────────────────────────────────────────────────────

const onlySaid = (term: SentTerm): Partial<SentTerm> =>
  Object.fromEntries(Object.entries(term).filter(([, value]) => value !== undefined));

/** What came of a change, by the names of the terms. */
interface Change {
  terms: Term[];
  added: string[];
  changed: string[];
  removed: string[];
}

export function changeTerms(
  before: readonly Term[],
  { terms: sent, remove }: { terms: readonly SentTerm[]; remove: readonly string[] },
): Change {
  // By their own names only: “linear space” can go by one term here, and become one of its own.
  const find = termFinder(before.map((term) => ({ ...term, also: [] })));
  const known = (name: string) => {
    const id = before.some((term) => term.id === name) ? name : find(name)?.id;
    return before.find((term) => term.id === id);
  };
  const going = new Set<Term>();
  for (const name of remove) {
    const term = known(name);
    if (!term) throw new Error(`There is no such term in this glossary: ${name}`);
    going.add(term);
  }

  const whole = ({ also = [], meaning = '', example = [], notThis = [], ...rest }: SentTerm) => ({
    ...onlySaid(rest as SentTerm),
    term: rest.term,
    also,
    meaning,
    example,
    notThis,
  });
  const replaced = new Map<Term, ReturnType<typeof whole> & { id: string }>();
  const added: ReturnType<typeof whole>[] = [];
  for (const term of sent) {
    const same = (term.id && known(term.id)) || known(term.plain ?? term.term);
    if (same && !going.has(same)) {
      const next = term.meaning ? term : { ...same, ...onlySaid(term) };
      replaced.set(same, { ...whole(next), id: same.id });
    } else if (term.meaning) {
      // Its id is made of its name: one that a model numbers itself would mean another next time.
      added.push(whole({ ...term, id: undefined }));
    } else throw new Error(`${JSON.stringify(term.term)} is new here, so it needs a meaning.`);
  }
  const kept = before.filter((term) => !going.has(term));
  const terms = linkFormulas(
    withIds([...kept.map((term) => replaced.get(term) ?? term), ...added]),
  );
  if (terms.length === 0) {
    throw new Error('That would leave no terms. The learner deletes a glossary themselves.');
  }
  if (terms.length > MOST_TERMS) {
    throw new Error(
      `A glossary has ${MOST_TERMS} terms at most, and this would be ${terms.length}.`,
    );
  }
  return {
    terms: relinkTerms(before, terms),
    added: added.map(({ term }) => term),
    changed: [...replaced.values()].map(({ term }) => term),
    removed: [...going].map(({ term }) => term),
  };
}

// ─── The tools ──────────────────────────────────────────────────────────────────────────────────

/** As Fairuz compares the names of items. */
const named = (title: string) => title.trim().toLocaleLowerCase();

/** The one of that name, when something is in it. */
async function glossaryNamed(title: string, projectId: string): Promise<string | null> {
  const items = await getItems({ kind, projectId });
  for (const { id } of items.filter((item) => named(item.title) === named(title))) {
    const item = await getItemWithData<Glossary>(id);
    if (item && termsIn(item.data).length > 0) return id;
  }
  return null;
}

const nameIsTaken = (title: string, itemId?: string) =>
  `Nothing was made: they have a glossary called ${JSON.stringify(title)} already${itemId ? ` (itemId ${itemId})` : ''}. Pass its itemId to add to it or to change it, or another title for one more.`;

export async function saveTerms(input: unknown, core: ToolCore): Promise<string> {
  const { itemId, title, terms, remove } = SaveSchema.parse(input);
  const { projectId } = core;
  if (!itemId && !title) {
    throw new Error('Pass a `title` for a new glossary, or the `itemId` of one that is there.');
  }
  if (!itemId) {
    const other = await glossaryNamed(title!, projectId);
    if (other) throw new Error(nameIsTaken(title!, other));
  }
  const files = await getFiles(projectId);
  const [onlyFile] = files.length === 1 ? files : [];
  const read = terms.map((term) => sentTerm(term, onlyFile?.id));
  const sent = read.map(({ term }) => term);

  let change!: Change;
  const target = itemId ? { kind, itemId } : { kind, title: title! };
  const item = await core.change<Glossary>(target, (data) => {
    const before = termsIn(data);
    // Made while this looked.
    if (!itemId && before.length > 0) throw new Error(nameIsTaken(title!));
    change = changeTerms(before, { terms: sent, remove });
    return { terms: change.terms };
  });

  const touched = new Set([...change.added, ...change.changed]);
  const lost = read.filter(({ hasLostSource }) => hasLostSource);
  const wrong = [
    ...lost.map(({ term }) => ({
      term: termName(term),
      why: 'Its source names no page: pass `page`, one number.',
    })),
    ...(await wrongSources(
      change.terms.filter(({ term }) => touched.has(term)),
      new Set(files.map(({ id }) => id)),
    )),
  ];
  return JSON.stringify({
    itemId: item.id,
    termCount: change.terms.length,
    ...(itemId
      ? { added: change.added, changed: change.changed, removed: change.removed }
      : { next: 'Once all of its terms are in, show it with open_item (kind plugin_item).' }),
    ...(wrong.length > 0
      ? {
          sourceNotFound: wrong,
          note: 'The learner opens the page of a term to see the passage it comes from. For those under `sourceNotFound` it cannot be shown: put them right with glossary_save, sending only `term` and `source`. Leave those that still do not work.',
        }
      : {}),
  });
}

/**
 * The terms whose passage is not where they say. The learner is shown it, so a wrong page or words
 * that nobody wrote should not stay.
 */
async function wrongSources(
  terms: readonly Term[],
  files: ReadonlySet<string>,
): Promise<{ term: string; why: string }[]> {
  const why = new Map<Term, string>();
  const toFind = new Map<string, { term: Term; page: number; passage: PlaceOnPage }[]>();
  for (const term of terms) {
    // One may come from the chat, not from a file.
    if (!term.source) continue;
    const { fileId, page, passage } = term.source;
    if (!fileId || !files.has(fileId)) {
      why.set(term, 'Its resourceId is not a file of this project.');
    } else if (!passage) {
      why.set(term, 'There is only a page: name the passage on it, in `passage`.');
    } else toFind.set(fileId, [...(toFind.get(fileId) ?? []), { term, page, passage }]);
  }
  for (const [fileId, its] of toFind) {
    // A file that is gone or can't be read can't be looked at.
    const problems = await checkPassages(fileId, its).catch(() => []);
    problems.forEach((problem, i) => {
      if (problem) why.set(its[i]!.term, problem);
    });
  }
  return terms.flatMap((term) => {
    const problem = why.get(term);
    return problem ? [{ term: termName(term), why: problem }] : [];
  });
}

/** A term as `glossary_save` takes it, so that it can be sent back with a change. */
function asSent({ source, ...term }: Term): object {
  const { fileId, page, passage } = source ?? {};
  const place =
    typeof passage === 'string'
      ? { passage }
      : passage && ('picture' in passage ? passage : { area: passage });
  const said = Object.entries(term).filter(([, value]) => value && value.length > 0);
  return {
    ...Object.fromEntries(said),
    ...(source && { source: { resourceId: fileId, page, ...place } }),
  };
}

export async function readTerms(input: unknown, { projectId }: ToolCore): Promise<string> {
  const { itemId, terms: wanted, from } = ReadSchema.parse(input);
  const item = await getItemWithData<Glossary>(itemId);
  if (item?.projectId !== projectId) {
    throw new Error(`There is no glossary ${itemId} in this project.`);
  }
  const all = termsIn(item.data);
  const find = termFinder(all);
  const found = wanted.map((name) => all.find(({ id }) => id === name) ?? find(name));
  const missing = wanted.filter((_, i) => !found[i]);
  const chosen = (wanted.length > 0 ? all.filter((term) => found.includes(term)) : all).slice(from);
  const shown: object[] = [];
  let room = PART_CHARS;
  for (const term of chosen) {
    const sent = asSent(term);
    room -= JSON.stringify(sent).length;
    if (room < 0) break;
    shown.push(sent);
  }
  const next = from + shown.length;
  return JSON.stringify({
    title: item.title,
    termCount: all.length,
    ...(missing.length > 0 ? { notThere: missing } : {}),
    ...(shown.length < chosen.length
      ? { goesOn: `This is not all of it: call it again with from ${next}.` }
      : {}),
    terms: shown,
  });
}
