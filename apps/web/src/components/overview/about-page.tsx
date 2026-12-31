import { Trans, useLingui } from '@lingui/react/macro';
import {
  ABOUT_PROJECT_SKILL,
  type Project,
  PROJECT_PURPOSE_MAX_CHARS,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
} from '@fairuz/contracts';
import { useNavigate } from '@tanstack/react-router';
import { type ReactNode, useId, useState } from 'react';
import { settingsAt } from '../../lib/workbench-search.ts';
import { projectNote, type ProjectText, useProjectNote } from '../../state/project-notes.ts';
import { useProjectsData } from '../../state/use-workbench-data.ts';
import { useNewChat } from '../chat/use-new-chat.ts';
import { NoteField } from '../note-field.tsx';
import { Button } from '../ui/button.tsx';
import { ChatIcon } from '../ui/icons.tsx';
import { TextLink } from '../ui/text-link.tsx';
import './about-page.css';

/**
 * What the learner tells the tutor about a project, a page of it like the others: what it is for
 * and how to work in it. The chat beside it can help with both.
 */
export function AboutPage({ projectId }: { projectId: string }) {
  const { projects } = useProjectsData();
  const project = projects.find(({ id }) => id === projectId);
  return project ? <AboutProject project={project} /> : null;
}

function AboutProject({ project }: { project: Project }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const purpose = useProjectNote(project, 'purpose');
  const tutorNote = useProjectNote(project, 'tutorNote');
  return (
    <div className="ov-card about-card">
      <AboutText
        project={project}
        field="purpose"
        state={purpose}
        maxChars={PROJECT_PURPOSE_MAX_CHARS}
        title={t`What it’s for`}
        hint={
          <Trans comment="Under “What it’s for”, about a project">
            What you want from it, by when, and where you stand. Fairuz keeps this up to date when
            something changes.
          </Trans>
        }
        placeholder={t({
          message:
            'I have an exam in organic chemistry on 14 June. I know the basics, but I get lost in the reaction mechanisms…',
          comment:
            'Placeholder: an example of what a learner can write about what a project is for',
        })}
      />
      <AboutText
        project={project}
        field="tutorNote"
        state={tutorNote}
        maxChars={PROJECT_TUTOR_NOTE_MAX_CHARS}
        title={t`How Fairuz should work here`}
        hint={
          <Trans comment="Under “How Fairuz should work here”. “About you” is the name of a card in Settings">
            What it should do or leave out, and when. Only you change this. For every project, use{' '}
            <TextLink
              onClick={() => void navigate({ ...settingsAt('about-you'), search: (prev) => prev })}
            >
              About you
            </TextLink>
            .
          </Trans>
        }
        placeholder={t({
          message: 'Speak French with me. When we finish a chapter, ask me what I take from it…',
          comment:
            'Placeholder: an example of what a learner can tell the tutor about working in one project. It shows a wish that says when it is meant',
        })}
      />
      <Talk
        project={project}
        isEmpty={
          !(purpose.text ?? project.purpose).trim() && !(tutorNote.text ?? project.tutorNote).trim()
        }
      />
    </div>
  );
}

/** What it is about, and beside it what they wrote. */
function AboutText({
  project,
  field,
  state,
  maxChars,
  title,
  hint,
  placeholder,
}: {
  project: Project;
  field: ProjectText;
  state: ReturnType<typeof useProjectNote>;
  maxChars: number;
  title: string;
  hint: ReactNode;
  placeholder: string;
}) {
  const hintId = useId();
  // Room for all of the example. It stays when they begin to write, or the page would move.
  const [isNew] = useState(() => !(state.text ?? project[field]).trim());
  return (
    <section>
      <div>
        <h2>{title}</h2>
        <p id={hintId}>{hint}</p>
      </div>
      <NoteField
        minRows={isNew ? 4 : 2}
        note={projectNote(project, field)}
        state={state}
        maxChars={maxChars}
        label={title}
        describedBy={hintId}
        placeholder={placeholder}
        conflict={
          <Trans comment="About a text that the learner is writing, which the tutor or another window changed at the same time">
            This was also changed somewhere else, such as in a chat. Which one do you want to keep?
          </Trans>
        }
        theirs={
          <Trans comment="Above the text as it was changed somewhere else">The other version</Trans>
        }
      />
    </section>
  );
}

/** Has the tutor go through both texts with them, in a chat of its own. */
function Talk({ project, isEmpty }: { project: Project; isEmpty: boolean }) {
  const { t } = useLingui();
  const newChat = useNewChat();
  const talk = async () => {
    // The tutor reads what is saved. What could not be says so beside its field.
    const fields = ['purpose', 'tutorNote'] as const;
    try {
      await Promise.all(fields.map((field) => projectNote(project, field).flush()));
    } catch {
      return;
    }
    newChat.start(
      isEmpty
        ? t({
            message: 'Help me write what this project is for, and how you should work here.',
            comment: 'Message sent to the tutor for the learner',
          })
        : t({
            message: 'Can we go through what I wrote about this project?',
            comment: 'Message sent to the tutor for the learner',
          }),
      { projectId: project.id, skillId: ABOUT_PROJECT_SKILL },
    );
  };
  return (
    <section className="about-talk">
      <div>
        <h2>
          {isEmpty ? (
            <Trans>Not sure what to write?</Trans>
          ) : (
            <Trans comment="Over a button that has Fairuz go through what the learner wrote about a project">
              Not sure it says what you mean?
            </Trans>
          )}
        </h2>
        <p>
          {isEmpty ? (
            <Trans>Fairuz asks you a few questions, and helps you put it into words.</Trans>
          ) : (
            <Trans>
              Fairuz asks about what is missing or unclear, and helps you put it into words. If
              nothing is, it says so.
            </Trans>
          )}
        </p>
      </div>
      <Button
        variant={isEmpty ? 'primary' : 'secondary'}
        icon={<ChatIcon size={16} />}
        disabled={newChat.busy}
        focusableWhenDisabled
        onClick={() => void talk()}
      >
        <Trans>Talk it through with Fairuz</Trans>
      </Button>
    </section>
  );
}
