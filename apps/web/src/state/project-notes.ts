import {
  PROJECT_PURPOSE_MAX_CHARS,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
  type Project,
} from '@fairuz/contracts';
import { msg, ph } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';
import { isolate } from '../lib/isolate.ts';
import { RpcError } from '../lib/server-messages.ts';
import { registerEditor } from './autosave.ts';
import { endsWithProject } from './ends-with-project.ts';
import { LearnerNote, type LearnerNoteState } from './learner-note.ts';
import { useNote } from './use-learner-note.ts';
import { getReadyRpcClient } from './use-workbench-data.ts';
import { workbenchStore } from './workbench-store.ts';

/** What a project is for, and how to work in it. */
export type ProjectText = 'purpose' | 'tutorNote';

const MAX_CHARS = {
  purpose: PROJECT_PURPOSE_MAX_CHARS,
  tutorNote: PROJECT_TUTOR_NOTE_MAX_CHARS,
} satisfies Record<ProjectText, number>;

/** What each is called now, which can change while its texts are kept here. */
const names = new Map<string, string>();
/** By project and text, as they outlive the page: what could not be saved is still here. */
const notes = new Map<string, LearnerNote>();

export function projectNote(
  { id: projectId, name }: Pick<Project, 'id' | 'name'>,
  field: ProjectText,
): LearnerNote {
  names.set(projectId, name);
  const key = `${field} ${projectId}`;
  const known = notes.get(key);
  if (known) return known;
  const note = new LearnerNote(
    {
      read: async () => {
        const project = await getReadyRpcClient().getProject(projectId);
        const text = project?.[field] ?? '';
        return { content: text, version: text };
      },
      save: async (content, baseVersion) => {
        try {
          const project = await getReadyRpcClient().updateProject(projectId, {
            [field]: content,
            basedOn: { [field]: baseVersion },
          });
          // The server leaves out spaces around it, which are not to go while somebody types.
          return { content, version: project[field] };
        } catch (err) {
          // Deleted meanwhile: there is nothing left to save it to.
          if (err instanceof RpcError && err.notice.code === 'project_not_found') {
            return { content, version: baseVersion };
          }
          throw err;
        }
      },
    },
    () =>
      workbenchStore.getState().setGlobalError(
        i18n._(
          msg({
            message: `Your last changes about “${ph({ project: isolate(names.get(projectId) ?? '') })}” aren’t saved. They are still there in About this project.`,
            comment:
              'project is the name of a project, and “About this project” that of a page of it',
          }),
        ),
      ),
    { maxChars: MAX_CHARS[field] },
  );
  notes.set(key, note);
  const unregister = registerEditor(() => note.flush());
  endsWithProject(projectId, () => {
    unregister();
    notes.delete(key);
    names.delete(projectId);
    note.end();
  });
  return note;
}

/** One of these texts while it is on screen. The tutor and other windows write there too. */
export const useProjectNote = (project: Project, field: ProjectText): LearnerNoteState =>
  useNote(projectNote(project, field), project[field]);
