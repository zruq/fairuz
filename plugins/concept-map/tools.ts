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
  type ConceptMap,
  fileOf,
  type Idea,
  ideaFinder,
  mapIn,
  MOST_IDEAS,
  MOST_LINKS,
  pairOf,
  type Place,
} from './map';
import { addToSight } from './sight';

/** What the tutor does with maps: it makes one, and keeps it up to date by itself. */

export const kind = 'map';
const TITLE_MAX_CHARS = 160;

// ─── What models send ───────────────────────────────────────────────────────────────────────────

/** They sometimes send a list or an object as JSON text. */
export function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

/** In JSON sent as text, `\\nu` of a formula comes as a line break and a `u`. */
const LOST: Record<string, string> = {
  '\n': '\\n',
  '\t': '\\t',
  '\r': '\\r',
  '\f': '\\f',
  '\b': '\\b',
};
const withFormulas = (value: string): string =>
  value.replace(/\$[^$]*\$/g, (formula) =>
    // oxlint-disable-next-line no-control-regex
    formula.replace(/[\n\t\r\f\u0008](?=[a-z])/g, (lost) => LOST[lost]!),
  );

export const text = z.string().transform(withFormulas).pipe(z.string().trim().min(1));
/** They leave out what does not apply, or send it empty. */
const optionalText = text.optional().catch(undefined);
const share = z.coerce.number().min(0).max(1);
const length = z.coerce.number().positive().max(1);
/** “p. 12” and “12-13” begin on page 12. */
const PageSchema = z.preprocess(
  (page) => (typeof page === 'string' ? /\d+/.exec(page)?.[0] : page),
  z.coerce.number('A page is one number, the pageNum in the file').int().positive(),
);
const optionalPage = PageSchema.optional().catch(undefined);
/** With the name that other tools have for the page, which models write here too. */
const SourceSchema = z.preprocess(
  // “p. 134” for a source is one that only names its page.
  (value) => (typeof value === 'string' ? { page: value } : value),
  z.object({
    resourceId: optionalText,
    page: optionalPage,
    pageNum: optionalPage,
    passage: optionalText,
    area: z
      .preprocess(parsed, z.object({ x: share, y: share, width: length, height: length }))
      .optional()
      .catch(undefined),
    picture: z.coerce.number().int().positive().optional().catch(undefined),
  }),
);
export const listOf = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => {
    const list = parsed(value) ?? [];
    return Array.isArray(list) ? list : [list];
  }, z.array(schema));
/** For what says nothing when it is left empty, as some send it. */
export const filledListOf = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => {
    const list = parsed(value) ?? [];
    return (Array.isArray(list) ? list : [list]).filter((one) => !isEmpty(one));
  }, z.array(schema));
const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  (typeof value === 'string' && value.trim() === '') ||
  (typeof value === 'object' && Object.values(value).every(isEmpty));

const SentIdeaSchema = z.object({
  name: text,
  /** What it is called now, when it gets another name. */
  was: optionalText,
  gist: optionalText,
  topic: optionalText,
  /** Each is read by itself: one that says nothing must not go unnoticed. */
  sources: listOf(z.preprocess(parsed, z.unknown())).optional(),
});
export const EndsSchema = z.preprocess(parsed, z.object({ from: text, to: text }));
const SentLinkSchema = z.object({
  from: text,
  to: text,
  says: optionalText,
  ask: optionalText,
  source: z.preprocess(parsed, z.unknown()).optional(),
});

const ChangeSchema = z.object({
  ideas: listOf(z.preprocess(parsed, SentIdeaSchema)).default([]),
  links: listOf(z.preprocess(parsed, SentLinkSchema)).default([]),
  removeIdeas: filledListOf(text).default([]),
  removeLinks: filledListOf(EndsSchema).default([]),
  // One that can't be read is a mistake: the map would have no limit, and nobody would know.
  upTo: z.preprocess(
    (page) => (page === null || page === '' ? undefined : page),
    PageSchema.optional(),
  ),
  upToFile: optionalText,
});
const MakeSchema = ChangeSchema.extend({
  title: text.transform((title) => title.slice(0, TITLE_MAX_CHARS).trim()),
}).refine(({ ideas }) => ideas.length > 1, 'A map needs its `ideas`, and how they connect.');
const UpdateSchema = ChangeSchema.extend({ itemId: text }).refine(
  ({ ideas, links, removeIdeas, removeLinks, upTo }) =>
    ideas.length + links.length + removeIdeas.length + removeLinks.length > 0 || upTo,
  'There is nothing to change.',
);

type Sent = z.infer<typeof ChangeSchema>;

interface Placed {
  places: Place[];
  /** Some named no page, so there is nothing to open. */
  hasLost: boolean;
}

function placesOf(sources: readonly unknown[], onlyFile: string | undefined): Placed {
  const said = sources.filter((source) => source !== null && source !== undefined && source !== '');
  const places = said.flatMap((source): Place[] => {
    const { resourceId, page, pageNum, passage, picture, area } =
      SourceSchema.safeParse(source).data ?? {};
    const on = page ?? pageNum;
    if (!on) return [];
    const fileId = resourceId ?? onlyFile;
    const where: PlaceOnPage | undefined = passage ?? (picture ? { picture } : area);
    return [{ ...(fileId && { fileId }), page: on, ...(where && { passage: where }) }];
  });
  return { places, hasLost: places.length < said.length };
}

// ─── Changing a map ─────────────────────────────────────────────────────────────────────────────

/** What came of a change. Ideas go by their names, and links by those of their two ends. */
interface Change {
  map: ConceptMap;
  added: string[];
  changed: string[];
  removed: string[];
  linksAdded: number;
  /** What was sent anew, by name, with the places it came with. */
  sent: { of: string; places: Place[]; hasLost: boolean }[];
  /** Links to be taken out that were not there. */
  notThere: string[];
}

const quoted = (name: string) => JSON.stringify(name);
const named = (names: readonly string[]) => names.map(quoted).join(', ');
const between = (from: string, to: string) => `${from} – ${to}`;

/** Whoever names an idea means that one, and never one whose name is merely like it. */
export function notOnMap(name: string, ideas: readonly Idea[]): Error {
  const like = ideaFinder(ideas)(name)?.idea.name;
  return new Error(
    `There is no idea ${quoted(name)} on this map.${like ? ` It may be ${quoted(like)}: then send that name.` : ''} The ideas are ${named(ideas.map((idea) => idea.name))}.`,
  );
}

export function changeMap(before: ConceptMap, sent: Sent, onlyFile?: string): Change {
  const known = ideaFinder(before.ideas);
  const ownName = (name: string) => known(name, ['written', 'capitals'])?.idea;
  const names = (ideas: Iterable<Idea>) => named([...ideas].map(({ name }) => name));
  const going = new Set(
    sent.removeIdeas.map((name) => {
      const idea = ownName(name);
      if (!idea) throw notOnMap(name, before.ideas);
      return idea.id;
    }),
  );
  const ideas = new Map(
    before.ideas.filter(({ id }) => !going.has(id)).map((idea) => [idea.id, idea]),
  );
  /** Those that get another name in this call, so that one can take the name of the next. */
  const renaming = new Set(sent.ideas.flatMap(({ was }) => (was && ownName(was)?.id) || []));
  const added = new Set<string>();
  /** Those that were added or renamed so far. In one call, two that are written differently are two. */
  const isNew = new Set<string>();
  const changed = new Set<string>();
  const news: Change['sent'] = [];
  // First those that get another name, which can be free for a new idea then.
  const inTurn = sent.ideas.toSorted((a, b) => Number(!a.was) - Number(!b.was));
  for (const { name, was, gist, topic, sources } of inTurn) {
    const { places, hasLost } = placesOf(sources ?? [], onlyFile);
    const here = ideaFinder([...ideas.values()])(name);
    const isIt = here?.by === 'written' || (here?.by === 'capitals' && !isNew.has(here.idea.id));
    const renamed = was ? ownName(was) : undefined;
    // Some send it for a new idea too, with the name that has.
    if (was && !renamed) {
      const like = known(was)?.idea;
      const isOther = like && !(isIt && here.idea.id === like.id);
      if (isOther || (!isIt && !gist)) throw notOnMap(was, before.ideas);
    }
    if (renamed && going.has(renamed.id)) {
      throw new Error(`${quoted(was!)} is taken out in the same call, so it can’t be renamed.`);
    }
    if (renamed && here && isIt && here.idea.id !== renamed.id && !renaming.has(here.idea.id)) {
      throw new Error(
        `${quoted(name)} is on the map already, so ${quoted(renamed.name)} can’t be called that. Take one of them out with \`removeIdeas\`, or pick another name.`,
      );
    }
    if (!renamed && here && !isIt && !isNew.has(here.idea.id)) {
      throw new Error(
        `${quoted(name)} may be ${quoted(here.idea.name)}, which is on the map. To change that one, send the name it has. If it is another idea, give it a name that tells the two apart.`,
      );
    }
    const same = renamed ?? (here && isIt ? here.idea : undefined);
    if (same) {
      const now = ideas.get(same.id)!;
      const isRenamed = Boolean(renamed) && name !== now.name;
      ideas.set(same.id, {
        ...now,
        ...(isRenamed && { name, topic: now.topic ?? now.name }),
        ...(gist && { gist }),
        ...(topic && { topic }),
        ...(places.length > 0 && { places }),
      });
      if (!added.has(same.id)) changed.add(same.id);
      if (isRenamed) isNew.add(same.id);
      news.push({ of: isRenamed ? name : now.name, places, hasLost });
      continue;
    }
    if (!gist) {
      throw new Error(
        `${quoted(name)} is new here, so it needs a \`gist\`. The map has ${names(ideas.values())}.`,
      );
    }
    const id = crypto.randomUUID().slice(0, 8);
    ideas.set(id, { id, name, gist, ...(topic && { topic }), places });
    added.add(id);
    isNew.add(id);
    news.push({ of: name, places, hasLost });
  }

  const find = ideaFinder([...ideas.values()]);
  for (const { id, name } of ideas.values()) {
    if (find(name, ['written'])?.idea.id === id) continue;
    throw new Error(`Two ideas would be called ${quoted(name)}. Give one of them another name.`);
  }
  /** By the name it has now, or by the one it had before this call, also of one that goes. */
  const idOf = (name: string, [first, second]: readonly (typeof find)[]): string => {
    const found =
      first!(name, ['written']) ??
      second!(name, ['written']) ??
      first!(name, ['capitals']) ??
      second!(name, ['capitals']);
    if (!found) throw notOnMap(name, [...ideas.values()]);
    return found.idea.id;
  };
  const endsOf = (link: { from: string; to: string }, by = [find, known]) => {
    const [from, to] = [idOf(link.from, by), idOf(link.to, by)];
    if (from === to) {
      throw new Error(
        `The link from ${quoted(link.from)} to ${quoted(link.to)} is from one idea to itself.`,
      );
    }
    return { from, to };
  };
  const links = new Map(
    before.links
      .filter(({ from, to }) => ideas.has(from) && ideas.has(to))
      .map((link) => [pairOf(link), link]),
  );
  const notThere: string[] = [];
  for (const ends of sent.removeLinks) {
    // It was there before the call, so the names from then come first.
    const link = endsOf(ends, [known, find]);
    const wentWithIdea = !ideas.has(link.from) || !ideas.has(link.to);
    if (!links.delete(pairOf(link)) && !wentWithIdea) notThere.push(between(ends.from, ends.to));
  }
  let linksAdded = 0;
  for (const { says, ask, source, ...ends } of sent.links) {
    const link = endsOf(ends);
    const gone = [link.from, link.to].find((id) => !ideas.has(id));
    if (gone) {
      throw new Error(
        `The link from ${quoted(ends.from)} to ${quoted(ends.to)} needs an idea that is taken out in the same call.`,
      );
    }
    const there = links.get(pairOf(link));
    const isSameWay = there?.from === link.from;
    if (!says && !isSameWay) {
      throw new Error(`The link from ${quoted(ends.from)} to ${quoted(ends.to)} needs \`says\`.`);
    }
    const { places, hasLost } = placesOf([source], onlyFile);
    if (!there) linksAdded++;
    links.set(pairOf(link), {
      ...(isSameWay ? there : {}),
      ...link,
      says: says ?? there!.says,
      ...(ask && { ask }),
      ...(places[0] && { place: places[0] }),
    });
    news.push({ of: between(ends.from, ends.to), places, hasLost });
  }

  const map: ConceptMap = { ideas: [...ideas.values()], links: [...links.values()] };
  const upTo = sent.upTo
    ? { fileId: sent.upToFile ?? before.upTo?.fileId ?? fileOf(map), page: sent.upTo }
    : before.upTo;
  if (upTo) map.upTo = { page: upTo.page, ...(upTo.fileId && { fileId: upTo.fileId }) };
  if (before.arranged) map.arranged = before.arranged;
  refuseTooMuch(map);
  refuseSpoilers(map);
  const nameOf = (id: string) => ideas.get(id)!.name;
  return {
    map,
    added: [...added].map(nameOf),
    changed: [...changed].map(nameOf),
    removed: before.ideas.filter(({ id }) => going.has(id)).map(({ name }) => name),
    linksAdded,
    sent: news,
    notThere,
  };
}

function refuseTooMuch({ ideas, links }: ConceptMap): void {
  if (ideas.length === 0) {
    throw new Error('That would leave nothing on it. The learner deletes a map themselves.');
  }
  if (ideas.length > MOST_IDEAS || links.length > MOST_LINKS) {
    throw new Error(
      `A map has ${MOST_IDEAS} ideas and ${MOST_LINKS} links at most, and this would have ${ideas.length} and ${links.length}. Make another one for another part.`,
    );
  }
}

/** Nothing of a story is on its map that is from after the page they are on, or may be. */
function refuseSpoilers({ ideas, links, upTo }: ConceptMap): void {
  if (!upTo) return;
  const name = (id: string) => ideas.find((idea) => idea.id === id)?.name ?? '';
  const unknown = [
    ...ideas.filter(({ places }) => places.length === 0).map((idea) => idea.name),
    ...links.filter(({ place }) => !place).map(({ from, to }) => between(name(from), name(to))),
  ];
  if (unknown.length > 0) {
    throw new Error(
      `This is the map of a story that they have read up to page ${upTo.page}, so each idea needs \`sources\` and each link a \`source\` with the page where it comes in. These have none: ${named(unknown)}.`,
    );
  }
  // In another volume a page number says nothing: the answer names those.
  const isLater = ({ fileId, page }: Place) =>
    page > upTo.page && (!fileId || !upTo.fileId || fileId === upTo.fileId);
  const later = [
    ...ideas.filter(({ places }) => places.some(isLater)).map((idea) => idea.name),
    ...links
      .filter(({ place }) => place && isLater(place))
      .map(({ from, to }) => between(name(from), name(to))),
  ];
  if (later.length > 0) {
    throw new Error(
      `They have read up to page ${upTo.page}, and this is from after it: ${named(later)}. Leave it out, or send a later \`upTo\` when they have read on.`,
    );
  }
}

// ─── The tools ──────────────────────────────────────────────────────────────────────────────────

/** As Fairuz compares the names of items. */
const asCompared = (title: string) => title.trim().toLocaleLowerCase();

/** The one of that name, when something is in it. */
async function mapNamed(title: string, projectId: string): Promise<string | null> {
  const items = await getItems({ kind, projectId });
  for (const { id } of items.filter((item) => asCompared(item.title) === asCompared(title))) {
    const item = await getItemWithData<ConceptMap>(id);
    if (item && mapIn(item.data).ideas.length > 0) return id;
  }
  return null;
}

export async function makeMap(input: unknown, core: ToolCore): Promise<string> {
  const { title, ...sent } = MakeSchema.parse(input);
  const isTaken = (itemId?: string) =>
    new Error(
      `Nothing was made: they have a map called ${JSON.stringify(title)} already${itemId ? ` (itemId ${itemId})` : ''}. Change that one with concept_map_update, or pass another title.`,
    );
  const other = await mapNamed(title, core.projectId);
  if (other) throw isTaken(other);
  return save(core, { kind, title }, sent, (before) => {
    // Made while this looked.
    if (before.ideas.length > 0) throw isTaken();
  });
}

export async function updateMap(input: unknown, core: ToolCore): Promise<string> {
  const { itemId, ...sent } = UpdateSchema.parse(input);
  return save(core, { kind, itemId }, sent);
}

async function save(
  core: ToolCore,
  target: { kind: string } & ({ title: string } | { itemId: string }),
  sent: Sent,
  look?: (before: ConceptMap) => void,
): Promise<string> {
  const { projectId } = core;
  const files = await getFiles(projectId);
  if (sent.upToFile && !files.some(({ id }) => id === sent.upToFile)) {
    throw new Error(
      `\`upToFile\` is no file of this project: ${quoted(sent.upToFile)}. It takes the resourceId of the file they are reading.`,
    );
  }
  const [onlyFile] = files.length === 1 ? files : [];
  let before!: ConceptMap;
  let change!: Change;
  const item = await core.change<ConceptMap>(target, (data) => {
    before = mapIn(data);
    look?.(before);
    change = changeMap(before, sent, onlyFile?.id);
    return change.map;
  });
  const { map, added, changed, removed, linksAdded, notThere } = change;
  const wasThere = new Set(before.ideas.map(({ id }) => id));
  const isNew = map.ideas.flatMap(({ id }) => (wasThere.has(id) ? [] : [id]));
  const hidden = new Set(addToSight(item.id, map, isNew));

  const linked = new Set(map.links.flatMap(({ from, to }) => [from, to]));
  const alone = map.ideas.filter(({ id }) => !linked.has(id)).map(({ name }) => name);
  const wrong = await wrongSources(change.sent, new Set(files.map(({ id }) => id)));
  const elsewhere = map.upTo?.fileId
    ? change.sent.filter(({ places }) =>
        places.some(({ fileId }) => fileId && fileId !== map.upTo!.fileId),
      )
    : [];
  return JSON.stringify({
    itemId: item.id,
    ideas: map.ideas.length,
    links: map.links.length,
    ...('itemId' in target
      ? { added, changed, removed, linksAdded }
      : { next: 'Show it with open_item (kind plugin_item).' }),
    ...(map.upTo ? { upTo: map.upTo.page } : {}),
    ...(notThere.length > 0 ? { linksNotThere: notThere } : {}),
    ...(hidden.size > 0
      ? {
          stillHidden: map.ideas.flatMap(({ id, name }) => (hidden.has(id) ? [name] : [])),
          aboutHidden:
            'You are going through the map with them, and what these are connected to is not in sight yet. They come in with concept_map_show.',
        }
      : {}),
    ...(alone.length > 0
      ? {
          notConnected: alone,
          aboutThose:
            'Nothing leads to these. Connect each with concept_map_update, or take it off the map.',
        }
      : {}),
    ...(elsewhere.length > 0
      ? {
          fromOtherFiles: elsewhere.map(({ of }) => of),
          aboutOtherFiles:
            'These are from another file than the one they are reading. Take off what comes after it.',
        }
      : {}),
    ...(wrong.length > 0
      ? {
          sourceNotFound: wrong,
          aboutSources:
            'The learner opens a page from the map to see the passage. For those under `sourceNotFound` it cannot be shown: put them right with concept_map_update, sending only the `name` and `sources` of an idea, or the ends and `source` of a link. Leave those that still do not work.',
        }
      : {}),
  });
}

/**
 * What was sent with a passage that is not where it says. The learner is shown it, so a wrong page or
 * words that nobody wrote should not stay.
 */
async function wrongSources(
  sent: Change['sent'],
  files: ReadonlySet<string>,
): Promise<{ of: string; why: string }[]> {
  const wrong: { of: string; why: string }[] = [];
  const toFind = new Map<string, { of: string; page: number; passage: PlaceOnPage }[]>();
  for (const { of, places, hasLost } of sent) {
    if (hasLost) wrong.push({ of, why: 'A source of it names no page: pass `page`, one number.' });
    for (const { fileId, page, passage } of places) {
      if (!fileId || !files.has(fileId)) {
        wrong.push({ of, why: 'Its resourceId is not a file of this project.' });
      } else if (passage) {
        toFind.set(fileId, [...(toFind.get(fileId) ?? []), { of, page, passage }]);
      }
    }
  }
  for (const [fileId, its] of toFind) {
    // A file that is gone or can't be read can't be looked at.
    const problems = await checkPassages(fileId, its).catch(() => []);
    problems.forEach((problem, i) => {
      if (problem) wrong.push({ of: its[i]!.of, why: `Page ${its[i]!.page}: ${problem}` });
    });
  }
  return wrong;
}
