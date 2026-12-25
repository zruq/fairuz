import {
  type AddedPlugin,
  type OpenedPluginFile,
  OWN_DATA_KIND,
  type PluginNameplate,
} from '@fairuz/contracts';
import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { Fragment, type ReactNode, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { describeServerMessage, RpcError } from '../../lib/server-messages.ts';
import { countedWith, textIn } from '../../plugins/added/words.ts';
import { isLoaded } from '../../plugins/plugins.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';
import { DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';

/** “1.0.0 · Somebody” */
export function Version({
  plugin: { version, author },
  more,
}: {
  plugin: Omit<PluginNameplate, 'name'>;
  more?: string;
}) {
  return (
    <>
      {[version, author, more].filter(Boolean).map((part, i) => (
        <Fragment key={part}>
          {i > 0 ? ' · ' : null}
          <bdi>{part}</bdi>
        </Fragment>
      ))}
    </>
  );
}

/** For whoever made the plugin, so it is in English. */
export function Details({ text }: { text: string }) {
  return (
    <pre
      dir="ltr"
      className="mt-2 max-h-60 overflow-y-auto rounded-lg border border-stone-200 bg-white p-3 text-start font-mono text-2xs break-words whitespace-pre-wrap text-stone-700 select-text"
    >
      {text}
    </pre>
  );
}

export function Problem({ error }: { error: Error | null }) {
  if (!error) return null;
  const detail = error instanceof RpcError ? error.notice.detail : null;
  return (
    <div role="alert" className="mt-2">
      <p className="text-xs text-red-700">
        {error instanceof RpcError ? describeServerMessage(error.notice) : error.message}
      </p>
      {detail ? <Details text={detail} /> : null}
    </div>
  );
}

function Ask({
  title,
  description,
  isPending,
  error,
  cancel,
  confirm,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  isPending: boolean;
  error: Error | null;
  cancel: ReactNode;
  confirm: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <DialogRoot open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent title={title} description={description}>
        {children}
        <Problem error={error} />
        <DialogFooter>
          <Button variant="ghost" disabled={isPending} onClick={onClose}>
            {cancel}
          </Button>
          <Button variant="primary" busy={isPending} disabled={isPending} onClick={onConfirm}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}

/** The one place that says what a plugin can do: there are no levels of that. */
export function TurnOn({
  id,
  plugin,
  files,
  onTurnedOn,
  onFailed,
  onRestart,
  onClose,
}: {
  id: string;
  plugin: PluginNameplate;
  files: string;
  onTurnedOn: () => Promise<void>;
  /** What they were asked about may be another one by now. */
  onFailed: () => Promise<void>;
  onRestart: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [isOn, setIsOn] = useState(false);
  const turnOn = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async () => {
      await getReadyRpcClient().turnOnPlugin({ id, files });
      setIsOn(true);
      await onTurnedOn();
    },
    onError: onFailed,
  });
  const leave = useMutation({
    mutationFn: async () => {
      // Only the window did not start again, and it would be on the next time.
      if (isOn) {
        await getReadyRpcClient().turnOffPlugin(id);
        await onFailed();
      }
      // The one it took the place of still runs here, also when they don't want this one yet.
      if (isLoaded(id)) await onRestart();
    },
    onSettled: onClose,
  });
  return (
    <Ask
      title={t`Turn on “${ph({ name: textIn(plugin.name) })}”?`}
      description={t`It can read, change and delete everything you have in Fairuz, such as your notes, highlights and mistakes, and send it anywhere. Turn it on only if you trust who made it.`}
      isPending={turnOn.isPending}
      error={turnOn.error}
      cancel={<Trans>Not now</Trans>}
      confirm={<Trans>Turn on</Trans>}
      onConfirm={() => turnOn.mutate()}
      onClose={() => (isOn || isLoaded(id) ? leave.mutate() : onClose())}
    >
      <p className="text-sm text-stone-800">
        <Version
          plugin={plugin}
          more={plugin.author ? undefined : t`It doesn’t say who made it.`}
        />
      </p>
    </Ask>
  );
}

export function Replace({
  opened: { plugin, replaces },
  onReplace,
  onReplaced,
  onClose,
}: {
  opened: OpenedPluginFile & { replaces: PluginNameplate };
  onReplace: () => Promise<void>;
  onReplaced: () => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const replace = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: onReplace,
    onSuccess: onReplaced,
  });
  return (
    <Ask
      title={t`Replace “${ph({ name: textIn(replaces.name) })}”?`}
      isPending={replace.isPending}
      error={replace.error}
      cancel={<Trans>Cancel</Trans>}
      confirm={<Trans>Replace</Trans>}
      onConfirm={() => replace.mutate()}
      onClose={onClose}
    >
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {[
          { label: t`Now`, version: replaces },
          { label: t`In the file`, version: plugin },
        ].map(({ label, version }) => (
          <div key={label} className="contents">
            <dt className="text-stone-600">{label}</dt>
            <dd className="text-stone-900">
              <bdi>{textIn(version.name)}</bdi> <Version plugin={version} />
            </dd>
          </div>
        ))}
      </dl>
    </Ask>
  );
}

/** “2 decks and 1 box”: what a plugin saved, in its own words where it has any. */
export function useSavedBy() {
  const { t } = useLingui();
  const { list } = useFormatters();
  return ({ json, saved }: AddedPlugin): string =>
    list(
      saved.map(({ kind, count }) => {
        if (kind === OWN_DATA_KIND) {
          return t({
            message: 'its own data',
            comment:
              'What a plugin keeps for itself, such as settings: “Also delete 2 decks and its own data”',
          });
        }
        const counted = json?.items[kind]?.counted;
        return counted
          ? countedWith(counted, count)
          : t({ message: plural(count, { one: '# item', other: '# items' }) });
      }),
    );
}

export function Remove({
  plugin,
  onRemoved,
  onRestart,
  onFailed,
  onClose,
}: {
  plugin: AddedPlugin;
  onRemoved: () => Promise<void>;
  onRestart: () => Promise<void>;
  /** It can be gone all the same, and only the window did not start again. */
  onFailed: () => Promise<void>;
  onClose: () => void;
}) {
  const { id, json, isThere, saved } = plugin;
  const { t } = useLingui();
  const [withItems, setWithItems] = useState(!isThere);
  const remove = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async () => {
      await getReadyRpcClient().removePlugin({ id, withItems });
      // Its code is in this window, and the lists have its items.
      if (isLoaded(id) || withItems) await onRestart();
      else await onRemoved();
    },
    onSuccess: onClose,
    onError: onFailed,
  });
  const name = json ? textIn(json.name) : id;
  const what = useSavedBy()(plugin);
  return (
    <Ask
      title={
        isThere
          ? t`Remove “${ph({ name })}”?`
          : t({
              message: `Delete what “${ph({ name })}” saved?`,
              comment: '{name} is a plugin that was removed',
            })
      }
      description={isThere ? t`Its folder goes to the trash.` : what}
      isPending={remove.isPending}
      error={remove.error}
      cancel={<Trans>Cancel</Trans>}
      confirm={isThere ? <Trans>Remove</Trans> : <Trans>Delete</Trans>}
      onConfirm={() => remove.mutate()}
      onClose={onClose}
    >
      {isThere && saved.length > 0 ? (
        <label className="flex items-center gap-2 text-sm text-stone-800">
          <input
            type="checkbox"
            checked={withItems}
            onChange={(event) => setWithItems(event.target.checked)}
          />
          <span>
            <Trans comment="What a plugin saved, as it calls it: “Also delete 2 decks”">
              Also delete <bdi>{what}</bdi>
            </Trans>
          </span>
        </label>
      ) : null}
    </Ask>
  );
}
