import type { AddedPlugin } from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { pluginInSettings, type PluginRef } from '../../lib/workbench-search.ts';
import { usePlaceInSettings } from '../../plugins/added/place-in-settings.ts';
import { WhyItIsOff } from '../../plugins/added/turned-off.tsx';
import type { Plugin } from '../../plugins/plugin.ts';
import { ourPlugins } from '../../plugins/plugins.ts';
import { Button } from '../ui/button.tsx';
import { FolderIcon, PlusIcon } from '../ui/icons.tsx';
import { isAddedOn, isNewToThem, type PluginChanges, usePluginChanges } from './plugin-changes.tsx';
import { Problem, useSavedBy } from './plugin-dialogs.tsx';
import { faceOf, type PluginFace, PluginPicture, useFaceOfOurs } from './plugin-face.tsx';
import { useOurSwitch } from './plugin-switch.tsx';
import { SaveFailed, SettingsCard } from './settings-section.tsx';

interface ShelfProps {
  /** Where the strip over the page has room for buttons. */
  bar: HTMLElement | null;
  onOpen: (plugin: PluginRef) => void;
}

/** All plugins there are: ours, then those from outside. Each leads to a page of its own. */
export function PluginShelf(props: ShelfProps) {
  const changes = usePluginChanges({
    place: { keep: () => place.keep(), forget: () => place.forget() },
  });
  const place = usePlaceInSettings(changes.data !== undefined);
  return (
    <div ref={place.ref}>
      <Shelf changes={changes} {...props} />
      {changes.question}
    </div>
  );
}

/** What is asked is beside it, for whoever has it: it can go on without the shelf. */
export function Shelf({
  changes: { data, switchOf, remove, addFile, notices },
  bar,
  onOpen,
}: ShelfProps & { changes: PluginChanges }) {
  const added = data?.plugins.filter(({ isThere }) => isThere) ?? [];
  const gone = data?.plugins.filter(({ isThere }) => !isThere) ?? [];
  return (
    <>
      {bar ? createPortal(<AddOne addFile={addFile} />, bar) : null}
      {notices}
      <NotAdded error={addFile.error} />

      <ul className="ov-cards">
        {ourPlugins().map((plugin) => (
          <Ours key={plugin.id} plugin={plugin} onOpen={onOpen} />
        ))}
        {added.map((plugin) => (
          <Added key={plugin.id} plugin={plugin} control={switchOf(plugin)} onOpen={onOpen} />
        ))}
      </ul>

      {gone.length > 0 ? <LeftBehind plugins={gone} onDelete={remove} /> : null}
    </>
  );
}

/** In the strip, so that nobody with many plugins has to scroll to it. */
function AddOne({ addFile }: Pick<PluginChanges, 'addFile'>) {
  const { t } = useLingui();
  const picker = useRef<HTMLInputElement>(null);
  const openFolder = window.fairuz?.openFolder;
  const folder = t`Open folder`;
  return (
    <>
      {openFolder ? (
        <Button
          variant="ghost"
          icon={<FolderIcon size={16} />}
          className="is-folder"
          aria-label={folder}
          title={folder}
          onClick={() => void openFolder('plugins')}
        >
          {folder}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        icon={<PlusIcon size={16} />}
        title={t({
          message: 'From a file you were sent, or made yourself.',
          comment: 'Tip of the button “Add a plugin”',
        })}
        busy={addFile.isPending}
        disabled={addFile.isPending}
        onClick={() => picker.current?.click()}
      >
        <Trans>Add a plugin</Trans>
      </Button>
      <input
        ref={picker}
        type="file"
        accept=".zip"
        hidden
        aria-label={t`Plugin file`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) addFile.mutate(file);
        }}
      />
    </>
  );
}

/** What was wrong with a file. The button is always there, so they can be far down the list. */
function NotAdded({ error }: { error: Error | null }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) place.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  return error ? (
    <div ref={place} className="mb-5 scroll-mt-5">
      <Problem error={error} />
    </div>
  ) : null;
}

function Ours({ plugin, onOpen }: { plugin: Plugin; onOpen: (plugin: PluginRef) => void }) {
  const face = useFaceOfOurs()(plugin);
  const { isOn, saveFailed, control } = useOurSwitch(plugin);
  return (
    <OnShelf face={face} isAdded={false} isFaint={!isOn} control={control} onOpen={onOpen}>
      {saveFailed ? <SaveFailed /> : null}
    </OnShelf>
  );
}

function Added({
  plugin,
  control,
  onOpen,
}: {
  plugin: AddedPlugin;
  control: ReactNode;
  onOpen: (plugin: PluginRef) => void;
}) {
  const face = faceOf(plugin);
  const { problem } = plugin;
  const isOn = isAddedOn(plugin);
  const isNew = !isOn && isNewToThem(plugin);
  return (
    <OnShelf
      face={face}
      isAdded
      isFaint={!isOn && !isNew}
      onOpen={onOpen}
      control={
        <>
          {isNew ? (
            <span className="rounded-full bg-chosen-wide px-2 py-0.5 text-2xs font-medium text-chosen-words">
              <Trans context="plugin">New</Trans>
            </span>
          ) : null}
          {control}
        </>
      }
    >
      <WhyItIsOff plugin={plugin} />
      {problem ? (
        <p className="mt-1 text-sm text-pretty text-danger-words">
          {describeServerMessage(problem)}
        </p>
      ) : null}
    </OnShelf>
  );
}

function OnShelf({
  face,
  isAdded,
  isFaint,
  control,
  onOpen,
  children,
}: {
  face: PluginFace;
  isAdded: boolean;
  isFaint: boolean;
  control: ReactNode;
  onOpen: (plugin: PluginRef) => void;
  children?: ReactNode;
}) {
  const plugin = { id: face.id, isAdded };
  return (
    // The name is the button, and all of this is its place.
    <li className="ov-card set-plugin">
      <PluginPicture face={face} isFaint={isFaint} className="" />
      <div>
        <div className="flex min-h-7 items-center justify-between gap-3">
          <h2 className="min-w-0">
            <button
              type="button"
              // Coming back from its page leads here again.
              data-plugin={pluginInSettings(plugin)}
              onClick={() => onOpen(plugin)}
              className="cursor-pointer text-start wrap-anywhere outline-none after:absolute after:inset-0 after:rounded-[18px] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-nuqta"
            >
              <bdi>{face.name}</bdi>
            </button>
          </h2>
          <span className="pointer-events-none relative z-1 flex shrink-0 items-center gap-2 *:[[role=switch]]:pointer-events-auto">
            {control}
          </span>
        </div>
        {face.about ? (
          <p className="set-plugin-about">
            <bdi>{face.about}</bdi>
          </p>
        ) : null}
        {children}
      </div>
    </li>
  );
}

function LeftBehind({
  plugins,
  onDelete,
}: {
  plugins: readonly AddedPlugin[];
  onDelete: (plugin: AddedPlugin) => void;
}) {
  const savedBy = useSavedBy();
  return (
    <SettingsCard title={<Trans>Saved by plugins you removed</Trans>}>
      <ul className="divide-y divide-stone-200">
        {plugins.map((plugin) => (
          <li key={plugin.id} className="flex items-center justify-between gap-6 py-3 text-sm">
            <p className="min-w-0">
              <bdi className="me-2 font-medium text-stone-900">{faceOf(plugin).name}</bdi>
              <span className="text-stone-600">{savedBy(plugin)}</span>
            </p>
            <Button variant="danger-soft" onClick={() => onDelete(plugin)}>
              <Trans>Delete…</Trans>
            </Button>
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}
