import type {
  AddedPlugin,
  AllowPluginChangesInput,
  OpenedPluginFile,
  PluginNameplate,
  PluginsListResult,
  TurnOnPluginInput,
} from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { create } from 'zustand';
import { restartWindow } from '../../plugins/added/restart.ts';
import { useAddedPlugins } from '../../plugins/added/use-added-plugins.ts';
import type { Plugin } from '../../plugins/plugin.ts';
import { allPlugins, isLoaded } from '../../plugins/plugins.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';
import { Switch } from '../ui/switch.tsx';
import { Remove, Replace, TurnOn } from './plugin-dialogs.tsx';
import { faceOf } from './plugin-face.tsx';

/** What is being asked, one at a time. */
type Question =
  | { ask: 'turnOn'; id: string; plugin: PluginNameplate; files: string }
  | { ask: 'replace'; opened: OpenedPluginFile & { replaces: PluginNameplate } }
  | { ask: 'remove'; plugin: AddedPlugin };

/** Where they put a switch, until the window has started again: nothing else shows it before. */
export const useChosen = create<Record<string, boolean | undefined>>(() => ({}));
const choose = (id: string, isOn?: boolean) => useChosen.setState({ [id]: isOn });

/**
 * The plugins from outside and all that can be done with them, on the shelf and on the page of
 * one. What changes here counts once the window has started again.
 */
export function usePluginChanges({
  place,
  onRemoved,
}: {
  /** Where the list is on the screen, to be there again once the window has started again. */
  place?: { keep: () => void; forget: () => void };
  /** One is gone, and nothing of it is in this window. */
  onRemoved?: () => void;
} = {}) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const data = useAddedPlugins();
  const [question, setQuestion] = useState<Question | null>(null);
  const close = () => setQuestion(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.addedPlugins });
  const restart = async (how?: Parameters<typeof restartWindow>[0]) => {
    place?.keep();
    try {
      await restartWindow(how);
    } catch (err) {
      place?.forget();
      throw err;
    }
  };
  const startWithThem = useMutation({ mutationFn: () => restart({ withAdded: true }) });

  const add = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (opened: OpenedPluginFile) => {
      await getReadyRpcClient().addPlugin(opened.token);
      await refresh();
    },
  });
  const askToTurnOn = ({ id, plugin, files }: OpenedPluginFile) =>
    setQuestion({ ask: 'turnOn', id, plugin, files });
  const addFile = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async (file: File) => {
      const fileId = await window.fairuz?.giveFile?.(file);
      if (!fileId) return;
      const opened = await getReadyRpcClient().openPluginFile(fileId);
      const { replaces } = opened;
      if (replaces) {
        setQuestion({ ask: 'replace', opened: { ...opened, replaces } });
        return;
      }
      await add.mutateAsync(opened);
      askToTurnOn(opened);
    },
  });

  /** While all of them are off, a switch only says what is on once they are not. */
  const turnedOn = async () => {
    if (!data?.isPaused) return restart();
    await refresh();
    close();
  };
  const chosen = useChosen();
  const turnOnOwn = useMutation({
    onMutate: ({ id }) => choose(id, true),
    // It can be on by now, and only the window did not start again.
    onError: refresh,
    onSettled: (_done, _error, { id }) => choose(id),
    mutationFn: async (input: TurnOnPluginInput) => {
      await getReadyRpcClient().turnOnPlugin(input);
      await turnedOn();
    },
  });
  const turnOff = useMutation({
    onMutate: (id) => choose(id, false),
    onSettled: (_done, _error, id) => choose(id),
    mutationFn: async (id: string) => {
      await getReadyRpcClient().turnOffPlugin(id);
      if (isLoaded(id)) await restart({ without: id });
      else await refresh();
    },
  });
  const allowChanges = useMutation({
    mutationFn: (input: AllowPluginChangesInput) => getReadyRpcClient().allowPluginChanges(input),
    onSettled: refresh,
  });

  const turn = ({ id, json, files, isOwn }: AddedPlugin, isOn: boolean) => {
    if (!isOn) turnOff.mutate(id);
    else if (json && files) {
      if (isOwn) turnOnOwn.mutate({ id, files });
      else setQuestion({ ask: 'turnOn', id, plugin: json, files });
    }
  };

  return {
    /** Undefined until it is known which there are. */
    data,
    addFile,
    /** What holds for more than one of them, above the rest. */
    notices: (
      <>
        {data?.isPaused ? (
          <Notice action={t`Turn on again`} does={startWithThem}>
            <Trans>Added plugins are off until Fairuz starts again.</Trans>
          </Notice>
        ) : null}
        {(question ? [] : stillRunning(data)).map((plugin) => (
          <Running key={plugin.id} plugin={plugin} />
        ))}
      </>
    ),
    /** The switch of one. One that is on can always be turned off, whatever is wrong with it. */
    switchOf: (plugin: AddedPlugin) =>
      plugin.problem === null || isAddedOn(plugin) ? (
        <Switch
          label={faceOf(plugin).name}
          checked={chosen[plugin.id] ?? isAddedOn(plugin)}
          onChange={(isOn) => turn(plugin, isOn)}
        />
      ) : null,
    allowChanges: (id: string, isAllowed: boolean) => allowChanges.mutate({ id, isAllowed }),
    remove: (plugin: AddedPlugin) => setQuestion({ ask: 'remove', plugin }),
    question:
      question?.ask === 'turnOn' ? (
        <TurnOn
          {...question}
          onTurnedOn={turnedOn}
          onFailed={refresh}
          onClose={close}
          onRestart={() => restart({ without: question.id })}
        />
      ) : question?.ask === 'replace' ? (
        <Replace
          {...question}
          onReplace={() => add.mutateAsync(question.opened)}
          onReplaced={() => askToTurnOn(question.opened)}
          onClose={close}
        />
      ) : question ? (
        <Remove
          plugin={question.plugin}
          onRemoved={async () => {
            await refresh();
            onRemoved?.();
          }}
          onRestart={() => restart({ without: question.plugin.id })}
          onFailed={refresh}
          onClose={close}
        />
      ) : null,
  };
}

export type PluginChanges = ReturnType<typeof usePluginChanges>;

/** One that is gone, and whose code is in this window until that starts again. */
const stillRunning = (data: PluginsListResult | undefined) =>
  data
    ? allPlugins().filter(
        ({ id }) => isLoaded(id) && !data.plugins.some((one) => one.id === id && one.isThere),
      )
    : [];

function Running({ plugin: { id, name } }: { plugin: Plugin }) {
  const { t } = useLingui();
  const restart = useMutation({ mutationFn: () => restartWindow({ without: id }) });
  return (
    <Notice action={t`Reload`} does={restart}>
      <Trans comment="{name} is a plugin">
        “{ph({ name: t(name) })}” was removed, but still runs.
      </Trans>
    </Notice>
  );
}

function Notice({
  action,
  does,
  children,
}: {
  action: string;
  does: { isPending: boolean; mutate: () => void };
  children: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="text-sm text-stone-900">{children}</p>
      <Button busy={does.isPending} disabled={does.isPending} onClick={() => does.mutate()}>
        {action}
      </Button>
    </div>
  );
}

/** Whether it runs, or would. Its folder can be another one by now, and what was loaded goes on. */
export const isAddedOn = ({ id, isOn }: AddedPlugin) => isOn || isLoaded(id);

/** One to look at: they never said yes to it, and could. */
export const isNewToThem = ({ isNew, problem }: AddedPlugin) => isNew && problem === null;
