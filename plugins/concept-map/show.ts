import { getItemWithData, type ToolCore } from 'fairuz';
import { z } from 'zod';
import { type ConceptMap, ideaFinder, mapIn, pairOf, plainText, sentenceOf } from './map';
import {
  ALL,
  comesIn,
  forget,
  hasLeftMeanwhile,
  inSight,
  isOnScreen,
  keepStep,
  nextTurn,
  placeOf,
  setSight,
  type Sight,
  sightOf,
} from './sight';
import { EndsSchema, filledListOf, kind, notOnMap, parsed, text } from './tools';

/** What the tutor lets be seen of a map: it goes through one with the learner, or shows a part. */

const ShowSchema = z.object({
  itemId: text,
  only: filledListOf(text).default([]),
  add: filledListOf(text).default([]),
  cover: filledListOf(EndsSchema).default([]),
  /** They leave out what does not apply, or send it empty. */
  all: z.preprocess(parsed, z.boolean()).optional().catch(undefined),
});
type Sent = Omit<z.infer<typeof ShowSchema>, 'itemId'>;

export function changeSight(map: ConceptMap, before: Sight, sent: Sent): Sight {
  const find = ideaFinder(map.ideas);
  const idOf = (name: string): string => {
    const found = find(name, ['written', 'capitals']);
    if (!found) throw notOnMap(name, map.ideas);
    return found.idea.id;
  };
  const pairs = new Set(map.links.map(pairOf));
  const ends = sent.cover.map(({ from, to }) => {
    const link = { from: idOf(from), to: idOf(to) };
    if (!pairs.has(pairOf(link))) {
      throw new Error(
        `There is no link between ${JSON.stringify(from)} and ${JSON.stringify(to)} on this map, so its words can’t be covered. Cover one that is there, or add it with concept_map_update.`,
      );
    }
    return link;
  });
  const [only, add] = [sent.only.map(idOf), sent.add.map(idOf)];

  const covered = new Set(ends.map(pairOf));
  const uncovered = new Set(
    [...before.covered, ...before.lookedUp].filter((pair) => !covered.has(pair)),
  );
  // The words of a link can come together with the next idea, and then that is what it is about.
  const about = covered.size > 0 ? covered : uncovered;
  const after = { ...ALL, covered, uncovered, about, turn: nextTurn() };
  if (sent.all) return after;

  const seen = inSight(map, before);
  const had = new Set(seen.ideas.map(({ id }) => id));
  // Nothing is hidden, and at the last step something can still stand out.
  if (only.length === 0 && seen === map && !before.isLed) return after;
  const ideas = new Set([
    ...(only.length > 0 ? only : had),
    ...add,
    // A link is only there with both of its ends.
    ...ends.flatMap((link) => [link.from, link.to]),
  ]);
  const sight = { ...after, ideas: map.ideas.every(({ id }) => ideas.has(id)) ? null : ideas };
  // Some send all that is to be there with each step, and not only what comes in.
  const goesOn = (seen !== map || before.isLed) && [...had].every((id) => ideas.has(id));
  if (goesOn) {
    const latest = new Set([...[...ideas].filter((id) => !had.has(id)), ...add]);
    if (latest.size === 0) {
      const { isLed, isUnderWay } = before;
      return { ...sight, isLed, isUnderWay, latest: before.latest };
    }
    return { ...sight, isLed: true, isUnderWay: true, latest, about: covered };
  }
  // It begins with one, or with what they have seen and the next. Else it is a part, in which nothing
  // is newer than the rest.
  const start = { ...sight, about: covered };
  if (only.length === 1) return { ...start, isLed: true, latest: ideas };
  if (add.length === 0) return start;
  return { ...start, isLed: true, isUnderWay: true, latest: new Set(add) };
}

export async function showOnMap(input: unknown, core: ToolCore): Promise<string> {
  const { itemId, ...sent } = ShowSchema.parse(input);
  const item = await getItemWithData<ConceptMap>(itemId);
  if (!item || item.kind !== kind || item.projectId !== core.projectId) {
    throw new Error(`There is no map with the itemId ${JSON.stringify(itemId)} in this project.`);
  }
  const map = mapIn(item.data);
  const now = sightOf(itemId);
  const place = placeToGoOnFrom(map, itemId, sent);
  const before = place ?? now;
  const after = changeSight(map, before, sent);
  if (hasLeftMeanwhile(itemId) && place) {
    keepStep(itemId, after);
    return JSON.stringify({
      onScreen: 'The whole map',
      note: 'They left while this was on its way, so it is not shown. The map keeps the step for when they go on. Do not explain it now.',
    });
  }
  // It is over, also when they had left it before.
  if (sent.all && !now.isLed) forget(itemId);
  setSight(itemId, after, map);
  return JSON.stringify(answerTo(map, before, after, sent, isOnScreen(itemId)));
}

/** They left in the middle and have the whole map in sight, and this goes on with it. */
function placeToGoOnFrom(map: ConceptMap, itemId: string, { only, add, all }: Sent): Sight | null {
  const place = placeOf(itemId);
  const now = sightOf(itemId);
  if (!place || all || now.isLed || inSight(map, now) !== map) return null;
  const seen = inSight(map, place);
  if (seen === map) return null;
  if (only.length === 0) return add.length > 0 ? place : null;
  // Some send all that is to be there, and not only what comes in.
  const find = ideaFinder(map.ideas);
  const named = new Set(only.map((name) => find(name, ['written', 'capitals'])?.idea.id));
  return seen.ideas.every(({ id }) => named.has(id)) ? place : null;
}

function answerTo(map: ConceptMap, before: Sight, after: Sight, sent: Sent, isOpen: boolean) {
  const seen = inSight(map, after);
  const isAll = seen === map;
  const isNew = comesIn(map, before, after);
  const names = (ideas: ConceptMap['ideas']) => ideas.map(({ name }) => name);
  const sentence = (link: ConceptMap['links'][number]) => plainText(sentenceOf(map, link));
  const isCovered = (link: ConceptMap['links'][number]) => after.covered.has(pairOf(link));
  const said = seen.links.filter(
    (link) => !isCovered(link) && (isNew.has(pairOf(link)) || before.covered.has(pairOf(link))),
  );
  const onIt = new Set(seen.ideas.map(({ id }) => id));
  const beside = new Set(
    map.links.flatMap(({ from, to }) =>
      onIt.has(from) === onIt.has(to) ? [] : [onIt.has(from) ? to : from],
    ),
  );
  const hidden = map.ideas.filter(({ id }) => !onIt.has(id));
  return {
    onScreen: isAll ? 'The whole map' : names(seen.ideas),
    ...(said.length > 0 && !sent.all ? { linksThatCameIn: said.map(sentence) } : {}),
    ...(after.covered.size > 0
      ? {
          withoutTheirWords: seen.links.filter(isCovered).map(sentence),
          aboutThose:
            'The learner sees the line and not what it says. Ask them how the two connect, without giving it away, and end your turn. The words come with your next call.',
        }
      : {}),
    ...(hidden.length > 0
      ? {
          hiddenBesideThose: names(hidden.filter(({ id }) => beside.has(id))),
          hiddenFurtherOff: names(hidden.filter(({ id }) => !beside.has(id))),
        }
      : {}),
    ...(isAll && !after.isLed && sent.add.length > 0 && sent.only.length === 0 && !sent.all
      ? {
          note: 'Nothing is hidden, and they are not in the middle of going through this map, so there was nothing to add. `only` begins.',
        }
      : {}),
    ...(isOpen
      ? {}
      : { next: 'The map is not on their screen: open_item (kind plugin_item, beside true).' }),
  };
}
