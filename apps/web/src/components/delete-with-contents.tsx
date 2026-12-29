import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Project, ProjectContents, Resource } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import { useFormatters } from '../i18n/format.ts';
import { itemKind } from '../plugins/plugins.ts';
import {
  useDeleteProjectMutation,
  useDeleteResourceMutation,
  useProjectContents,
  useResourceContents,
} from '../state/use-workbench-data.ts';
import { useTabActions } from '../state/use-workbench-tabs.ts';
import { tabKey } from '../state/workbench-tabs.ts';
import { Button } from './ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from './ui/dialog.tsx';

/** Asks before a project is deleted for good, with everything in it. */
export function DeleteProjectDialog({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const contents = useProjectContents(project.id);
  const goes = useWhatGoes(contents.data);
  const { mutate, isPending, error } = useDeleteProjectMutation();
  const hasFiles = (contents.data?.files ?? 0) > 0;
  return (
    <DeleteDialog
      title={t({
        message: `Delete “${ph({ title: project.name })}”?`,
        comment: 'The name of a project',
      })}
      description={[
        contents.isError ? t`Permanently deletes this project and everything in it.` : goes,
        hasFiles ? t`Your original files on this computer are kept.` : null,
      ]}
      isReady={!contents.isPending}
      isPending={isPending}
      error={error}
      confirm={<Trans>Delete project</Trans>}
      onConfirm={() => mutate(project.id, { onSuccess: onClose })}
      onClose={onClose}
    />
  );
}

/** Asks before a file is taken out of its project, with what was marked in it. */
export function RemoveFileDialog({
  resource,
  onClose,
}: {
  resource: Resource;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const contents = useResourceContents(resource.id);
  const goes = useWhatGoes(contents.data);
  const { mutate, isPending, error } = useDeleteResourceMutation();
  const tabActions = useTabActions();
  return (
    <DeleteDialog
      title={t({
        message: `Remove “${ph({ title: resource.title })}”?`,
        comment: 'The name of a file in a project',
      })}
      description={[
        contents.isError ? t`Permanently deletes its highlights and their comments.` : goes,
        resource.kind === 'web'
          ? t`Chats about it are kept.`
          : t`Chats about it and your original file are kept.`,
      ]}
      isReady={!contents.isPending}
      isPending={isPending}
      error={error}
      confirm={<Trans>Remove file</Trans>}
      onConfirm={() =>
        mutate(resource.id, {
          onSuccess: () => {
            tabActions.close(tabKey({ kind: 'pdf', id: resource.id }), { forget: true });
            onClose();
          },
        })
      }
      onClose={onClose}
    />
  );
}

/** "Permanently deletes 4 files, 12 chats and 3 notes." Null when there is nothing. */
function useWhatGoes(contents: Partial<ProjectContents> | undefined): string | null {
  const { t } = useLingui();
  const format = useFormatters();
  if (!contents) return null;
  const {
    files = 0,
    notes = 0,
    comments = 0,
    highlights = 0,
    chats = 0,
    pluginItems = [],
  } = contents;
  const { savedItems = 0, drawnPages = 0 } = contents;
  const items = [
    files > 0 ? t({ message: plural(files, { one: '# file', other: '# files' }) }) : null,
    chats > 0 ? t({ message: plural(chats, { one: '# chat', other: '# chats' }) }) : null,
    notes > 0 ? t({ message: plural(notes, { one: '# note', other: '# notes' }) }) : null,
    highlights > 0
      ? t({ message: plural(highlights, { one: '# highlight', other: '# highlights' }) })
      : null,
    comments > 0
      ? t({ message: plural(comments, { one: '# comment', other: '# comments' }) })
      : null,
    drawnPages > 0
      ? t({
          message: plural(drawnPages, { one: 'drawings on # page', other: 'drawings on # pages' }),
          comment: 'In the list of what is deleted: pages of a file that the learner drew on',
        })
      : null,
    ...pluginItems.map(({ count, ...type }) => itemKind(type)?.counted(count) ?? null),
    savedItems > 0
      ? t({ message: plural(savedItems, { one: '# saved item', other: '# saved items' }) })
      : null,
  ].filter((item) => item !== null);
  if (items.length === 0) return null;
  return t({
    message: `Permanently deletes ${ph({ list: format.list(items) })}.`,
    comment: 'list counts what is deleted, e.g. “4 files, 12 chats, and 3 notes”',
  });
}

/** The question before something is deleted for good. */
export function DeleteDialog({
  title,
  description,
  isReady,
  isPending,
  error,
  confirm,
  keep,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  description: ReadonlyArray<string | null>;
  /** What goes with it is known, so that it can be agreed to. */
  isReady: boolean;
  isPending: boolean;
  error: Error | null;
  confirm: ReactNode;
  /** The button that leaves everything as it is, where “Cancel” says something else. */
  keep?: ReactNode;
  /** What else they can choose. */
  children?: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
    >
      <DialogContent
        title={title}
        description={isReady ? description.filter((part) => part !== null).join(' ') : ''}
      >
        {children}
        {error ? (
          <p className="text-xs text-red-700" role="alert">
            {error.message || t`Could not delete item. Try again.`}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose
            render={
              <Button variant="ghost" disabled={isPending}>
                {keep ?? <Trans>Cancel</Trans>}
              </Button>
            }
          />
          <Button
            variant="danger"
            busy={isPending}
            disabled={!isReady || isPending}
            onClick={onConfirm}
          >
            {isPending ? <Trans>Deleting…</Trans> : confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
