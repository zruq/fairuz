import { Trans, useLingui } from '@lingui/react/macro';
import {
  OWN_DATA_KIND,
  type PluginItem,
  type PluginItemDetail,
  type SetTutorChangeInput,
  type TutorChangeResult,
} from '@fairuz/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogRoot,
} from '../../components/ui/dialog.tsx';
import { RedoIcon, UndoIcon } from '../../components/ui/icons.tsx';
import { inTurn } from '../../lib/in-turn.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { itemSaveKey, saveUnsaved } from '../../state/autosave.ts';
import { cacheOpenings, cachePluginItem } from '../../state/plugin-items.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import type { ItemData } from '../plugin.ts';
import { formatOf } from '../plugins.ts';
import { carriedOver, contentOf, savedData } from './item-content.ts';
import { changeClosed, type ItemSaver, leftItem, openItem } from './item-saver.ts';
import { cacheOwnData, ownDataTurn } from './own-data.ts';
import { useIsUndoLeftOut } from './own-undo.ts';
import { showPicture } from './show-picture.ts';

/**
 * The server may have done what it was asked, and only its answer got lost. So it is asked what is in
 * the item now. Throws what went wrong when that shows that nothing was done.
 */
async function afterLostAnswer(
  { id, kind, pluginId }: Pick<PluginItem, 'id' | 'kind' | 'pluginId'>,
  err: unknown,
  isDone: (now: PluginItemDetail) => boolean,
): Promise<PluginItemDetail> {
  if (err instanceof RpcError) throw err;
  const client = getReadyRpcClient();
  const now = await (kind === OWN_DATA_KIND
    ? client.getOwnData(pluginId)
    : client.getPluginItem(id));
  if (!now || !isDone(now)) throw err;
  return now;
}

/**
 * What the tutor changed in an item can be taken back, whether the item is open or not. The
 * server keeps the other version, so that this can be undone as well. What the learner did since
 * stays where the plugin can keep it. Where it can't, this changes nothing and returns false, until
 * it is called with `later` once they know that this goes too.
 */
function setTutorChange(
  queryClient: QueryClient,
  item: PluginItem,
  later?: 'goes',
): Promise<boolean> {
  const { id } = item;
  const format = formatOf(item);
  const trade = async (): Promise<PluginItemDetail | null> => {
    const to = item.tutorChange === 'in' ? 'out' : 'in';
    const ask = (later: SetTutorChangeInput['later']): Promise<TutorChangeResult> =>
      getReadyRpcClient()
        .setTutorChange({ itemId: id, tutorChange: to, later })
        .catch(async (err: unknown) => {
          const isDone = (now: PluginItemDetail) => now.item.tutorChange === to;
          return { later: null, detail: await afterLostAnswer(item, err, isDone) };
        });
    // Nothing is saved between the two: a save of an open item waits for this one.
    let answer = await ask(later);
    const carried = answer.later && format && carriedOver(format, answer.later);
    if (carried) answer = await ask(carried);
    return answer.later ? null : answer.detail;
  };
  const turn = item.kind === OWN_DATA_KIND ? ownDataTurn(item.pluginId) : itemSaveKey(id);
  return inTurn(turn, async () => {
    // What the learner did last in it counts as well.
    if (!openItem(id)) await saveUnsaved(itemSaveKey(id));
    const open = openItem(id);
    if (open) {
      return open.trade(async () => {
        const detail = await trade();
        return detail && shown(queryClient, detail);
      });
    }

    const now = await changeClosed(id, async () => {
      const detail = await trade();
      if (!detail) return null;
      cacheOpenings(queryClient, detail.item, detail.data);
      const now = shown(queryClient, detail);
      (openItem(id) ?? leftItem(id))?.traded(now);
      return now;
    });
    if (!now) return false;
    // An open one makes its own.
    if (format && item.projectId && !openItem(id)) {
      await showPicture(queryClient, now.item, format, now.data);
    }
    return true;
  });
}

const shown = (queryClient: QueryClient, { item, data }: PluginItemDetail) => {
  if (item.kind === OWN_DATA_KIND) cacheOwnData(queryClient, { item, data });
  else cachePluginItem(queryClient, item);
  return { item, data: savedData(formatOf(item), data, item.dataVersion) };
};

/** Has an open item start again from `start`, where that drops something the tutor changed. */
export async function discardWithTutorChange(
  queryClient: QueryClient,
  item: Pick<PluginItem, 'id' | 'kind' | 'pluginId'>,
  saver: ItemSaver,
  start: ItemData | null,
): Promise<void> {
  const content = start && contentOf(saver.kind, start);
  const discard = () =>
    getReadyRpcClient()
      .discardPluginItem({ itemId: item.id, content })
      .catch((err: unknown) =>
        afterLostAnswer(item, err, ({ data }) => data === (content?.data ?? null)),
      );
  await inTurn(itemSaveKey(item.id), () =>
    saver.trade(async () => shown(queryClient, await discard())),
  );
}

/**
 * Says that the tutor changed this item, and undoes it. Then it is there to put that back. It asks
 * first only where the learner's own work would go with it.
 */
export function TutorChangeButton({
  item,
  className,
  wordsClassName = '',
}: {
  item: PluginItem;
  className?: string;
  /** Where its words go away. Null where there are none. */
  wordsClassName?: string | null;
}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const [isAsking, setIsAsking] = useState(false);
  const change = useMutation({
    mutationFn: (later?: 'goes') => setTutorChange(queryClient, item, later),
    onSuccess: (isDone) => setIsAsking(!isDone),
    // It may not be kept any more, and then there is no button.
    onError: () =>
      queryClient.invalidateQueries({
        queryKey: item.projectId
          ? queryKeys.pluginItems(item.projectId)
          : queryKeys.ownData(item.pluginId),
      }),
  });
  const isLeftOut = useIsUndoLeftOut(item.id);
  if (!item.tutorChange || isLeftOut) return null;
  const isIn = item.tutorChange === 'in';
  const label = isIn ? t`Undo Fairuz’s change` : t`Redo Fairuz’s change`;
  // Also asked right after such a click, when it is the way to get back what went with that. So it
  // says what comes as well, and nothing here may sound as if only staying kept their work.
  return (
    <>
      <Button
        variant="ghost"
        icon={isIn ? <UndoIcon size={13} /> : <RedoIcon size={13} />}
        busy={change.isPending}
        disabled={change.isPending}
        onClick={() => change.mutate(undefined)}
        aria-label={label}
        title={label}
        className={className}
      >
        {wordsClassName === null ? null : <span className={wordsClassName}>{label}</span>}
      </Button>
      <DialogRoot open={isAsking} onOpenChange={setIsAsking}>
        <DialogContent
          title={isIn ? t`Undo Fairuz’s change?` : t`Redo Fairuz’s change?`}
          description={
            isIn
              ? t`The version from before comes back as it was. What you did since then goes.`
              : t`The version with the change comes back as it was. What you did since then goes.`
          }
        >
          <DialogFooter>
            <DialogClose
              render={
                <Button variant="ghost">
                  <Trans>Leave it as it is</Trans>
                </Button>
              }
            />
            <Button
              variant="danger"
              onClick={() => {
                setIsAsking(false);
                change.mutate('goes');
              }}
            >
              {isIn ? t`Undo anyway` : t`Redo anyway`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </>
  );
}
