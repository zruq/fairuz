import type { AddedPlugin } from '@fairuz/contracts';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useRef } from 'react';
import { describeServerMessage } from '../../lib/server-messages.ts';
import { pluginInSettings, type PluginRef } from '../../lib/workbench-search.ts';
import { usePlaceInSettings } from '../../plugins/added/place-in-settings.ts';
import { WhyItIsOff } from '../../plugins/added/turned-off.tsx';
import type { Plugin } from '../../plugins/plugin.ts';
import { ourPlugins } from '../../plugins/plugins.ts';
import { Button } from '../ui/button.tsx';
import { isAddedOn, isNewToThem, type PluginChanges, usePluginChanges } from './plugin-changes.tsx';
import { Problem, useSavedBy } from './plugin-dialogs.tsx';
import { faceOf, type PluginFace, PluginPicture, useFaceOfOurs } from './plugin-face.tsx';
import { useOurSwitch } from './plugin-switch.tsx';
import { SaveFailed, SettingsCard } from './settings-section.tsx';

/** All plugins there are: ours, then those from outside. Each leads to a page of its own. */
export function PluginShelf({ onOpen }: { onOpen: (plugin: PluginRef) => void }) {
  const changes = usePluginChanges({
    place: { keep: () => place.keep(), forget: () => place.forget() },
  });
  const place = usePlaceInSettings(changes.data !== undefined);
  return (
    <div ref={place.ref}>
      <Shelf changes={changes} onOpen={onOpen} />
      {changes.question}
    </div>
  );
}

/** What is asked is beside it, for whoever has it: it can go on without the shelf. */
export function Shelf({
  changes: { data, switchOf, remove, addFile, notices },
  onOpen,
}: {
  changes: PluginChanges;
  onOpen: (plugin: PluginRef) => void;
}) {
  const { t } = useLingui();
  const picker = useRef<HTMLInputElement>(null);
  const added = data?.plugins.filter(({ isThere }) => isThere) ?? [];
  const gone = data?.plugins.filter(({ isThere }) => !isThere) ?? [];
  const openFolder = window.fairuz?.openFolder;
  return (
    <>
      {notices}

      <ul className="ov-cards">
        {ourPlugins().map((plugin) => (
          <Ours key={plugin.id} plugin={plugin} onOpen={onOpen} />
        ))}
        {added.map((plugin) => (
          <Added key={plugin.id} plugin={plugin} control={switchOf(plugin)} onOpen={onOpen} />
        ))}
        <li className="ov-card set-plugin-add">
          <h2 tabIndex={-1} className="rounded-sm">
            <Trans>Add a plugin</Trans>
          </h2>
          <p className="set-plugin-about mt-1">
            <Trans comment="Under “Add a plugin”">
              From a file you were sent, or made yourself.
            </Trans>
          </p>
          <div className="mt-4 -ms-0.5 flex flex-wrap gap-1.5">
            <Button
              busy={addFile.isPending}
              disabled={addFile.isPending}
              onClick={() => picker.current?.click()}
            >
              <Trans comment="Adds a plugin">Add from a file…</Trans>
            </Button>
            {openFolder ? (
              <Button variant="ghost" onClick={() => void openFolder('plugins')}>
                <Trans>Open plugins folder</Trans>
              </Button>
            ) : null}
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
          </div>
          <Problem error={addFile.error} />
        </li>
      </ul>

      {gone.length > 0 ? <LeftBehind plugins={gone} onDelete={remove} /> : null}
    </>
  );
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
