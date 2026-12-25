import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Resource } from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MENTION_KIND_LABELS, PRIMITIVE_DELETE_MENU_LABELS, workLabel } from '../../lib/labels.ts';
import { usePageNames } from '../../lib/page-names.ts';
import type { OverviewSection } from '../../lib/workbench-search.ts';
import { DeleteItemDialog } from '../../plugins/items/delete-item-dialog.tsx';
import { updatePluginItem } from '../../state/plugin-items.ts';
import { useTabActions } from '../../state/use-workbench-tabs.ts';
import {
  useRenameResourceMutation,
  useRenameThreadMutation,
  useRpcReady,
  useTogglePinThreadMutation,
  useUpdateArtifactMutation,
  useUpdateMistakeMutation,
  useUpdateNotePageMutation,
} from '../../state/use-workbench-data.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import type { TabRef } from '../../state/workbench-tabs.ts';
import { DeleteArtifactDialog } from '../artifacts/artifact-menu.tsx';
import { useMistakeOf } from '../artifacts/mistake/use-mistake.ts';
import { DeleteChatDialog } from '../chat/delete-chat-dialog.tsx';
import { RemoveFileDialog } from '../delete-with-contents.tsx';
import { DeleteNoteDialog } from '../notes/delete-note-dialog.tsx';
import { PROJECT_PAGES } from '../overview/project-pages.ts';
import { ThingIcon, usePageText, useShortFact } from '../overview/thing-parts.tsx';
import {
  type ChatThing,
  inSection,
  isAbout,
  type ItemThing,
  type MistakeThing,
  type NoteThing,
  pageOf,
  type QuizThing,
  type Thing,
} from '../overview/things.ts';
import { ResourceIcon } from '../resource-icon.tsx';
import {
  BookIcon,
  ChatIcon,
  CheckIcon,
  ExpandIcon,
  InfoIcon,
  PinIcon,
  RenameIcon,
  RetryIcon,
  SplitIcon,
  TrashIcon,
} from '../ui/icons.tsx';
import { MenuItem, MenuSeparator } from '../ui/menu.tsx';
import { AboutFileDialog } from './about-file-dialog.tsx';
import { SideRowWithMenu } from './sidebar-parts.tsx';

const useMenuLabel = () => {
  const { t } = useLingui();
  return (title: string) =>
    t({ message: `Options for ${ph({ title })}`, comment: 'The name of a file' });
};

/** The pages that can be about one file, as its menu lists them. */
const ABOUT_A_FILE = [
  'highlights',
  'notes',
  'aids',
  'mistakes',
  'chats',
] as const satisfies readonly OverviewSection[];

export function FileRow({
  file,
  things,
  isOn,
}: {
  file: Resource;
  /** All there is in the project. */
  things: readonly Thing[];
  isOn: boolean;
}) {
  const { t } = useLingui();
  const ready = useRpcReady();
  const rename = useRenameResourceMutation();
  const menuLabel = useMenuLabel();
  const pageText = usePageText();
  const { open, openPage, openToSide, askAbout } = useTabActions();
  const [isShowingAbout, setShowingAbout] = useState(false);
  const [isRemoving, setRemoving] = useState(false);
  const { id, title, kind, pageCount } = file;
  const ref = { kind: 'pdf', id } as const;
  const page = pageOf(file);
  const about = ABOUT_A_FILE.flatMap((section) => {
    const count = inSection(things, section).filter((thing) => isAbout(thing, id)).length;
    return count > 0 ? [{ section, count, ...PROJECT_PAGES[section] }] : [];
  });
  const see = {
    highlights: <Trans comment="In the menu of a file: its highlights">See highlights</Trans>,
    notes: (
      <Trans comment="In the menu of a file: what they wrote and drew about it">
        See notes and boards
      </Trans>
    ),
    aids: <Trans comment="In the menu of a file: what was made from it">See study aids</Trans>,
    mistakes: <Trans comment="In the menu of a file: those made with it">See mistakes</Trans>,
    chats: <Trans comment="In the menu of a file: the chats about it">See chats</Trans>,
  } as const;
  const details = [
    title,
    pageCount ? t({ message: plural({ pageCount }, { one: '# page', other: '# pages' }) }) : null,
    file.isScanned && kind === 'pdf' ? t({ message: 'Scanned', context: 'PDF' }) : null,
  ].filter(Boolean);
  return (
    <SideRowWithMenu
      icon={<ResourceIcon kind={kind} size={15} />}
      name={title}
      title={details.join('\n')}
      meta={file.lastPage ? pageText(id, page) : null}
      isOn={isOn}
      onOpen={() => open(ref, { startAt: page })}
      onKeep={() => open(ref, { startAt: page, keep: true })}
      rename={{
        label: t`File name`,
        maxLength: 240,
        save: (next) => rename.mutate({ resourceId: id, title: next }),
      }}
      menuLabel={menuLabel(title)}
      menu={(startNaming) => (
        <>
          <OpenToSide onClick={() => openToSide(ref, page)} />
          <AskAboutIt onClick={() => askAbout(ref, page)} />
          {about.length > 0 ? <MenuSeparator /> : null}
          {about.map(({ section, count, Icon }) => (
            <MenuItem key={section} onClick={() => openPage(section, id)}>
              <Icon size={16} />
              {see[section]}
              <small>{count}</small>
            </MenuItem>
          ))}
          <MenuSeparator />
          <Rename disabled={!ready} onClick={startNaming} />
          <MenuItem disabled={!ready} onClick={() => setShowingAbout(true)}>
            <InfoIcon size={16} />
            <Trans>About this file…</Trans>
          </MenuItem>
          <MenuItem disabled={!ready} onClick={() => setRemoving(true)} danger>
            <TrashIcon size={16} />
            <Trans comment="Takes a file out of a project">Remove from project…</Trans>
          </MenuItem>
        </>
      )}
    >
      {isShowingAbout ? (
        <AboutFileDialog file={file} onClose={() => setShowingAbout(false)} />
      ) : null}
      {isRemoving ? <RemoveFileDialog resource={file} onClose={() => setRemoving(false)} /> : null}
    </SideRowWithMenu>
  );
}

export function ChatRow({ thing, isOn }: { thing: ChatThing; isOn: boolean }) {
  const { t } = useLingui();
  const ready = useRpcReady();
  const togglePin = useTogglePinThreadMutation();
  const rename = useRenameThreadMutation();
  const shortFact = useShortFact();
  const menuLabel = useMenuLabel();
  const { open, openChat } = useTabActions();
  const [isDeleting, setDeleting] = useState(false);
  const { thread, title } = thing;
  const isReading = thing.reading !== null && thing.reading.stage !== 'done';
  return (
    <SideRowWithMenu
      icon={<ThingIcon thing={thing} size={15} />}
      name={title}
      title={title}
      meta={
        isReading ? (
          shortFact(thing)
        ) : thread.pinned ? (
          <PinIcon
            size={11}
            aria-hidden={false}
            aria-label={t({ message: 'Pinned', context: 'status' })}
          />
        ) : null
      }
      isOn={isOn}
      onOpen={() => openChat(thread)}
      rename={{
        label: t`Chat name`,
        maxLength: 160,
        save: (next) => rename.mutate({ thread, title: next }),
      }}
      menuLabel={menuLabel(title)}
      menu={(startNaming) => (
        <>
          <MenuItem onClick={() => open({ kind: 'chat', id: thread.id }, { keep: true })}>
            <ExpandIcon size={16} />
            <Trans context="action">Open in a tab</Trans>
          </MenuItem>
          <GoToPage thing={thing} />
          <MenuSeparator />
          <MenuItem
            disabled={!ready || togglePin.isPending}
            onClick={() => togglePin.mutate(thread)}
          >
            <PinIcon size={16} />
            {thread.pinned ? <Trans>Unpin from sidebar</Trans> : <Trans>Pin to sidebar</Trans>}
          </MenuItem>
          <Rename disabled={!ready} onClick={startNaming} />
          <MenuItem disabled={!ready} onClick={() => setDeleting(true)} danger>
            <TrashIcon size={16} />
            <Trans>Delete…</Trans>
          </MenuItem>
        </>
      )}
    >
      <DeleteChatDialog thread={isDeleting ? thread : null} onOpenChange={setDeleting} />
    </SideRowWithMenu>
  );
}

/** What stands in “Recently opened”: neither a file nor a chat, which have lists of their own. */
export type RecentThing = NoteThing | ItemThing | QuizThing | MistakeThing;

export const refOf = (thing: RecentThing): TabRef => {
  switch (thing.kind) {
    case 'note':
      return { kind: 'note', id: thing.note.id };
    case 'item':
      return { kind: 'plugin_item', id: thing.item.id };
    default:
      return { kind: 'artifact', id: thing.artifact.id };
  }
};

export function RecentRow({ thing, isOn }: { thing: RecentThing; isOn: boolean }) {
  const { t } = useLingui();
  const ready = useRpcReady();
  const menuLabel = useMenuLabel();
  const far = useHowFar()(thing);
  const rename = useRename(thing);
  const { open, openToSide, askAbout, close } = useTabActions();
  const [isDeleting, setDeleting] = useState(false);
  const { title } = thing;
  const ref = refOf(thing);
  const what =
    thing.kind === 'note'
      ? t(MENTION_KIND_LABELS.note)
      : thing.kind === 'item'
        ? t(thing.is.name)
        : t(workLabel(thing.artifact));
  return (
    <SideRowWithMenu
      icon={<ThingIcon thing={thing} size={15} />}
      name={title}
      title={[title, what].join('\n')}
      meta={far ? <span className="truncate">{far}</span> : null}
      isOn={isOn}
      onOpen={() => open(ref)}
      onKeep={() => open(ref, { keep: true })}
      rename={rename}
      menuLabel={menuLabel(title)}
      menu={(startNaming) => (
        <>
          <OpenToSide onClick={() => openToSide(ref)} />
          <GoToPage thing={thing} />
          <AskAboutIt onClick={() => askAbout(ref)} />
          <MenuSeparator />
          {thing.kind === 'mistake' ? <PutAway thing={thing} /> : null}
          {thing.kind === 'quiz' ? <PinWork thing={thing} /> : null}
          <Rename disabled={!ready} onClick={startNaming} />
          <MenuItem disabled={!ready} onClick={() => setDeleting(true)} danger>
            <TrashIcon size={16} />
            {'artifact' in thing ? (
              t(PRIMITIVE_DELETE_MENU_LABELS[thing.artifact.primitive])
            ) : (
              <Trans>Delete…</Trans>
            )}
          </MenuItem>
        </>
      )}
    >
      {!isDeleting ? null : thing.kind === 'note' ? (
        <DeleteNoteDialog
          note={thing.note}
          onClose={() => setDeleting(false)}
          onDeleted={() => close(thing.key, { forget: true })}
        />
      ) : thing.kind === 'item' ? (
        <DeleteItemDialog
          item={thing.item}
          onClose={() => setDeleting(false)}
          onDeleted={() => close(thing.key, { forget: true })}
        />
      ) : (
        <DeleteArtifactDialog artifact={thing.artifact} onOpenChange={setDeleting} />
      )}
    </SideRowWithMenu>
  );
}

/** How a quiz stands, or something of a plugin, as short as the end of a row. */
function useHowFar() {
  const { t } = useLingui();
  const outOf = (done: number, total: number) =>
    t({
      message: `${ph({ part: done })} of ${ph({ total })}`,
      comment:
        'At the end of a row: the part of a chapter that is read, or the right answers of a quiz, e.g. “3 of 5”',
    });
  return (thing: RecentThing): string | null => {
    if (thing.kind === 'item') return thing.standing?.text ?? null;
    if (thing.kind !== 'quiz' || !thing.marks) return null;
    if (thing.isSubmitted) {
      return outOf(thing.marks.filter((mark) => mark === 'right').length, thing.questions);
    }
    const left = thing.marks.filter((mark) => mark === 'open').length;
    return left > 0
      ? t({
          message: plural(left, { one: '# left', other: '# left' }),
          comment: 'At the end of the row of a quiz that was begun: questions without an answer',
        })
      : null;
  };
}

/** Changes its name where it is saved, also while it is open. */
function useRename(thing: RecentThing) {
  const { t } = useLingui();
  const note = useUpdateNotePageMutation();
  const artifact = useUpdateArtifactMutation();
  const queryClient = useQueryClient();
  const failed = (err: unknown) =>
    workbenchStore.getState().setGlobalError(err instanceof Error ? err.message : String(err));
  return {
    label: t({ message: 'Name', comment: 'Field with the name of a note, a quiz or the like' }),
    maxLength: 200,
    save: (title: string) => {
      if (thing.kind === 'note') {
        note.mutate({ notePageId: thing.note.id, title }, { onError: failed });
      } else if (thing.kind === 'item') {
        updatePluginItem(queryClient, { itemId: thing.item.id, title }).catch(failed);
      } else artifact.mutate({ artifactId: thing.artifact.id, title });
    },
  };
}

const OpenToSide = ({ onClick }: { onClick: () => void }) => (
  <MenuItem onClick={onClick}>
    <SplitIcon size={16} />
    <Trans>Open to the side</Trans>
  </MenuItem>
);

const AskAboutIt = ({ onClick }: { onClick: () => void }) => (
  <MenuItem onClick={onClick}>
    <ChatIcon size={16} />
    <Trans comment="In the menu of a file, a note or the like: a new chat with it open beside">
      Ask about it
    </Trans>
  </MenuItem>
);

const Rename = ({ disabled, onClick }: { disabled: boolean; onClick: () => void }) => (
  <MenuItem disabled={disabled} onClick={onClick}>
    <RenameIcon size={16} />
    <Trans>Rename</Trans>
  </MenuItem>
);

/** The page of a file that it is about. A quiz has none to go to (`things.ts`). */
function GoToPage({ thing }: { thing: Thing }) {
  const pages = usePageNames();
  const { open } = useTabActions();
  const { fileId, page } = thing;
  if (!fileId || !page) return null;
  return (
    <MenuItem onClick={() => open({ kind: 'pdf', id: fileId }, { page })}>
      <BookIcon size={16} />
      <Trans comment="Goes to a page of a file">
        Go to p. {ph({ page: pages.name(fileId, page) })}
      </Trans>
    </MenuItem>
  );
}

function PutAway({ thing }: { thing: MistakeThing }) {
  const mistake = useMistakeOf(thing.artifact);
  const update = useUpdateMistakeMutation();
  if (!mistake) return null;
  const { id: mistakeId, resolved } = mistake;
  return (
    <MenuItem
      disabled={update.isPending}
      onClick={() =>
        update.mutate({ projectId: thing.artifact.projectId, mistakeId, resolved: !resolved })
      }
    >
      {resolved ? <RetryIcon size={16} /> : <CheckIcon size={16} />}
      {resolved ? (
        <Trans comment="Puts a mistake back on the list">Take it up again</Trans>
      ) : (
        <Trans comment="Puts a mistake away that the learner no longer makes">
          I know this now
        </Trans>
      )}
    </MenuItem>
  );
}

function PinWork({ thing: { artifact } }: { thing: QuizThing }) {
  const update = useUpdateArtifactMutation();
  return (
    <MenuItem
      disabled={update.isPending}
      onClick={() => update.mutate({ artifactId: artifact.id, pinned: !artifact.pinned })}
    >
      <PinIcon size={16} />
      {artifact.pinned ? <Trans>Unpin from sidebar</Trans> : <Trans>Pin to sidebar</Trans>}
    </MenuItem>
  );
}
