import type { AddedPlugin } from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describeServerMessage } from '../../lib/server-messages.ts';
import type { PluginRef } from '../../lib/workbench-search.ts';
import { WhyItIsOff } from '../../plugins/added/turned-off.tsx';
import type { Plugin } from '../../plugins/plugin.ts';
import { isLoaded, ourPlugins } from '../../plugins/plugins.ts';
import { usePlugins } from '../../plugins/use-plugins.ts';
import { useUpdateState } from '../../state/update-state.ts';
import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { Button } from '../ui/button.tsx';
import {
  ChevronLeftIcon,
  ExportIcon,
  FolderIcon,
  MoreIcon,
  PenIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import {
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuRoot,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu.tsx';
import { isAddedOn, isNewToThem, type PluginChanges, usePluginChanges } from './plugin-changes.tsx';
import { Details, Version } from './plugin-dialogs.tsx';
import { faceOf, type PluginFace, PluginPicture, useFaceOfOurs } from './plugin-face.tsx';
import { PluginPlaces } from './plugin-places.tsx';
import { Shelf } from './plugin-shelf.tsx';
import { useOurSwitch } from './plugin-switch.tsx';
import { SaveFailed } from './settings-section.tsx';

interface Ways {
  /** Where the strip over the page has room for buttons: the shelf has some. */
  bar: HTMLElement | null;
  onShelf: () => void;
  /** The page of another one, here in Settings. */
  onPlugin: (plugin: PluginRef) => void;
  onUpdates: () => void;
  /** The page that a plugin has in the app. */
  onOpen: (id: string) => void;
}

/** One plugin: what it adds and where that is, and all that can be done with it. */
export function PluginPage({ plugin, ...ways }: Ways & { plugin: PluginRef }) {
  const changes = usePluginChanges({ onRemoved: ways.onShelf });
  const { data, question } = changes;
  const { id, isAdded } = plugin;
  const ours = isAdded ? undefined : ourPlugins().find((one) => one.id === id);
  const added = isAdded ? data?.plugins.find((one) => one.id === id && one.isThere) : undefined;
  return (
    <>
      {ours ? (
        <Ours plugin={ours} hasSaved={data?.oursWithItems.includes(id) ?? false} {...ways} />
      ) : added ? (
        <Added plugin={added} changes={changes} {...ways} />
      ) : // It is not known yet which there are, or it is gone. That can be for a moment, as when a
      // newer version takes the place of its folder, and then its page is back.
      data ? (
        <Shelf changes={changes} bar={ways.bar} onOpen={ways.onPlugin} />
      ) : null}
      {/* Out here: it is still asked when the plugin is gone, or there again. */}
      {question}
    </>
  );
}

function Ours({ plugin, hasSaved, ...ways }: Ways & { plugin: Plugin; hasSaved: boolean }) {
  const { isOn, saveFailed, control } = useOurSwitch(plugin);
  return (
    <Page
      face={useFaceOfOurs()(plugin)}
      isFaint={!isOn}
      isOn={isOn}
      running={isOn ? plugin : null}
      hasKept={!isOn && hasSaved}
      control={control}
      {...ways}
    >
      {saveFailed ? <SaveFailed /> : null}
    </Page>
  );
}

function Added({
  plugin,
  changes: { switchOf, allowChanges, remove, notices },
  ...ways
}: Ways & { plugin: AddedPlugin; changes: PluginChanges }) {
  const { t } = useLingui();
  const { id, json, isOwn, isAgreed, problem, saved } = plugin;
  const face = faceOf(plugin);
  const isOn = isAddedOn(plugin);
  const inUse = usePlugins();
  const openFolder = window.fairuz?.openFolder;
  const hasUpdates = useUpdateState((s) => s.state.phase !== 'off');
  const saveAsFile = useMutation({
    mutationFn: async () => {
      await getReadyRpcClient().savePluginAsFile(id);
      await openFolder?.('exports');
    },
  });
  const showFolder = () => void openFolder?.(`plugins/${id}`);
  return (
    <Page
      face={face}
      isFaint={!isOn && !isNewToThem(plugin)}
      isOn={isOn}
      control={switchOf(plugin)}
      running={(isLoaded(id) && inUse.find((one) => one.id === id)) || null}
      hasKept={!isOn && problem === null && saved.length > 0}
      notice={notices}
      actions={
        <MenuRoot>
          <MenuTrigger
            aria-label={t`Options for ${ph({ title: face.name })}`}
            render={<Button variant="ghost" icon={<MoreIcon size={15} />} />}
          />
          <MenuPopup>
            {openFolder ? (
              <>
                <MenuItem onClick={showFolder}>
                  <FolderIcon size={14} />
                  <Trans>Open folder</Trans>
                </MenuItem>
                {json ? (
                  <MenuItem onClick={() => saveAsFile.mutate()}>
                    <ExportIcon size={14} />
                    <Trans>Save as a file</Trans>
                  </MenuItem>
                ) : null}
              </>
            ) : null}
            {/* Only once they said yes to it, since nobody asks again after this. */}
            {isAgreed ? (
              <MenuCheckboxItem
                checked={isOwn}
                onCheckedChange={(isAllowed) => allowChanges(id, isAllowed)}
              >
                <PenIcon size={14} />
                <Trans>Allow changes to its files</Trans>
              </MenuCheckboxItem>
            ) : null}
            {openFolder || isAgreed ? <MenuSeparator /> : null}
            <MenuItem onClick={() => remove(plugin)} danger>
              <TrashIcon size={14} />
              <Trans>Remove…</Trans>
            </MenuItem>
          </MenuPopup>
        </MenuRoot>
      }
      {...ways}
    >
      {json ? (
        <p className="mt-1 text-xs text-stone-600">
          <Version plugin={json} more={isOwn ? t`Its files may change` : undefined} />
        </p>
      ) : null}
      <WhyItIsOff plugin={plugin} />
      {problem ? (
        <div className="mt-3">
          <p role="alert" className="text-sm text-pretty text-danger-words">
            {describeServerMessage(problem)}
          </p>
          {problem.detail ? (
            <>
              <Details text={problem.detail} />
              {/* Written only for one that could be read once. */}
              {json ? (
                <p className="mt-3 text-sm text-pretty text-stone-700">
                  <Trans>Everything that goes wrong is in errors.txt, in its folder.</Trans>
                </p>
              ) : null}
            </>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
            {problem.code === 'plugin_needs_newer_fairuz' && hasUpdates ? (
              <Button onClick={ways.onUpdates}>
                <Trans>Check for updates</Trans>
              </Button>
            ) : null}
            {problem.detail && openFolder ? (
              <Button icon={<FolderIcon size={14} />} onClick={showFolder}>
                <Trans>Open folder</Trans>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Page>
  );
}

function Page({
  face,
  isFaint,
  isOn,
  running,
  hasKept,
  notice,
  control,
  actions,
  onShelf,
  onOpen,
  children,
}: Ways & {
  face: PluginFace;
  isFaint: boolean;
  isOn: boolean;
  /** While the app uses it. */
  running: Plugin | null;
  /** It is off, and there may be something that it saved. */
  hasKept: boolean;
  notice?: ReactNode;
  /** Its switch, where it can be turned on. */
  control: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      {notice}
      <div className="ov-cards">
        <section className="ov-card is-wide ov-go-on set-plugin-page">
          <div className="ov-go-on-words">
            <Button
              variant="ghost"
              icon={<ChevronLeftIcon size={12} />}
              onClick={onShelf}
              className="set-shelf-link"
            >
              <Trans>All plugins</Trans>
            </Button>
            <h2 tabIndex={-1} className="rounded-sm outline-offset-4">
              <bdi>{face.name}</bdi>
            </h2>
            {face.about ? (
              <p className="ov-ahead">
                <bdi>{face.about}</bdi>
              </p>
            ) : null}
            {children}
            {hasKept ? (
              <p className="mt-3 text-xs text-pretty text-stone-700">
                <Trans>What you made with it is kept, and comes back when you turn it on.</Trans>
              </p>
            ) : null}
            <div className="ov-go-on-foot">
              <div className="set-plugin-foot">
                {control ? (
                  <span className="flex items-center gap-2.5">
                    {control}
                    <span aria-hidden>
                      {isOn ? (
                        <Trans context="plugin">On</Trans>
                      ) : (
                        <Trans context="plugin">Off</Trans>
                      )}
                    </span>
                  </span>
                ) : null}
                <span className="ms-auto flex items-center gap-1">
                  {actions}
                  {running?.page ? (
                    <Button onClick={() => onOpen(face.id)}>
                      <Trans context="the page of a plugin">Open</Trans>
                    </Button>
                  ) : null}
                </span>
              </div>
            </div>
          </div>
          <div className="ov-go-on-page">
            <PluginPicture face={face} isFaint={isFaint} className="" />
          </div>
        </section>
        {running ? <PluginPlaces plugin={running} /> : null}
      </div>
    </>
  );
}
