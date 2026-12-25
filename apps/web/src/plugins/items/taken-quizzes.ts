import type { Now, TakenQuiz } from '@fairuz/contracts';
import type { QueryClient } from '@tanstack/react-query';
import type { Work } from 'fairuz/next';
import { inTurn } from '../../lib/in-turn.ts';
import { getDayNow, ownNow } from '../../state/use-day-now.ts';
import { cacheWorkPlace } from '../../state/work-places.ts';
import { untilSaved } from '../../state/work-under-way.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { writeDown } from '../added/errors.ts';
import type { ItemData } from '../plugin.ts';
import { allPlugins, isRunning } from '../plugins.ts';
import { changedByLearner } from './change-item.ts';
import { copyOf, isItemData } from './item-content.ts';

/** What the data is once a quiz of it was taken. Throws, in words for whoever writes the plugin. */
function withQuiz(
  quizTaken: NonNullable<Work['quizTaken']>,
  data: ItemData,
  { partId, quizId, day, score, before }: TakenQuiz,
  now: Now,
): ItemData {
  const after: unknown = quizTaken(data, partId, { quizId, day, score, before }, ownNow(now));
  if (!isItemData(after)) throw new TypeError('work.quizTaken gave no data of an item.');
  return after;
}

/**
 * Has the plugins make something of the quizzes of their items that were taken, and saves that as
 * the learner's work. They wait on the server until this is done, also for a plugin that was off or a
 * window that was closed. What one of them can't take stays there and holds nobody else up. `of`: only
 * of one quiz, for whoever waits for that.
 */
export async function countTakenQuizzes(
  queryClient: QueryClient,
  of: { quizId?: string } = {},
): Promise<void> {
  try {
    const waiting = await getReadyRpcClient().listTakenQuizzes(of);
    for (const itemId of new Set(waiting.map((quiz) => quiz.itemId))) {
      await inTurn(`taken-quizzes ${itemId}`, () => countOf(queryClient, itemId));
    }
  } catch (err) {
    console.error('[fairuz] taken quizzes could not be asked for:', err);
  }
}

/** All of an item at once: it can have many, as when its plugin was off for long. */
async function countOf(queryClient: QueryClient, itemId: string): Promise<void> {
  const client = getReadyRpcClient();
  let failed: unknown;
  let pluginId: string | null = null;
  try {
    // Asked for again: whoever had the turn before took some in, and the item can be gone by now.
    const quizzes = await client.listTakenQuizzes({ itemId });
    if (quizzes.length === 0) return;
    const { item } = await client.getPluginItem(itemId);
    const plugin = allPlugins().find(({ id }) => id === item.pluginId);
    const quizTaken = plugin?.items?.[item.kind]?.next?.work?.quizTaken;
    if (!plugin || !quizTaken || !isRunning(plugin.id)) return;
    pluginId = plugin.id;
    const now = await getDayNow(queryClient);
    let taken: TakenQuiz[] = [];
    await untilSaved(
      changedByLearner(queryClient, plugin, { kind: item.kind, itemId }, (data) => {
        if (!data) throw new Error('There is nothing in this item.');
        // It can be called again, with what they did meanwhile.
        taken = [];
        failed = undefined;
        let next = data;
        for (const quiz of quizzes) {
          try {
            // One of its own: when it fails halfway, nothing of that is saved.
            next = withQuiz(quizTaken, copyOf(next), quiz, now);
            taken.push(quiz);
          } catch (err) {
            failed = err;
          }
        }
        if (taken.length === 0) throw failed;
        return next;
      }),
      plugin.id,
    );
    const counted = taken.map(({ partId, runId, score }) => ({ partId, runId, score }));
    for (const place of await client.countQuizzes(itemId, counted)) {
      cacheWorkPlace(queryClient, place);
    }
  } catch (err) {
    failed = err;
  }
  if (failed === undefined) return;
  console.error('[fairuz] a plugin could not take in how a quiz went:', failed);
  if (pluginId) writeDown(failed, { pluginId });
}
