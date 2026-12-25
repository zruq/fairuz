import { Trans, useLingui } from '@lingui/react/macro';
import {
  FILE_TITLE_MAX_CHARS,
  type Project,
  PROJECT_NAME_MAX_CHARS,
  PROJECT_PURPOSE_MAX_CHARS,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
  type ProjectStart,
  type Resource,
  type SetupProposal,
  type ThreadMessage,
} from '@fairuz/contracts';
import { useId, useState } from 'react';
import {
  openSetupDraft,
  setSetupDraft,
  type SetupChoices,
  setupChoices,
} from '../../state/setup-drafts.ts';
import { Button } from '../ui/button.tsx';
import { ArrowUpIcon } from '../ui/icons.tsx';
import { StartReplies } from './replies.tsx';
import './setup-card.css';

/** Text that is changed where it stands, with what it is in front of it. */
function Line({ label, ...field }: { label: string } & Omit<FieldProps, 'label'>) {
  const id = useId();
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <Field id={id} {...field} />
    </>
  );
}

interface FieldProps {
  id?: string;
  /** For one without a label on screen. */
  label?: string;
  value: string;
  maxLength: number;
  className: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function Field({ id, label, value, maxLength, className, disabled, onChange }: FieldProps) {
  return (
    <textarea
      id={id}
      rows={1}
      dir="auto"
      aria-label={label}
      value={value}
      maxLength={maxLength}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.replace(/\n+/g, ' '))}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.key !== 'Enter') return;
        e.preventDefault();
        e.currentTarget.blur();
      }}
      className={className}
    />
  );
}

/**
 * What the tutor proposes for a new project, each part of it open to change. Nothing is saved
 * before it is accepted, and picking what to do next accepts it too.
 */
export function SetupLabel({
  replyId,
  proposal,
  messages,
  resources,
  disabled,
}: {
  replyId: string;
  proposal: SetupProposal;
  /** The chat it is in. */
  messages: readonly ThreadMessage[];
  resources: readonly Resource[];
  disabled: boolean;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState(() => openSetupDraft(replyId, proposal, messages));
  /** With what it was opened with, a field stays while it is changed back to nothing. */
  const [opened] = useState(draft);
  // Most projects need no note, so it is only there when the tutor thought of one.
  const hasNote = [proposal, opened].some(({ tutorNote }) => tutorNote !== '');
  const change = (changes: Partial<SetupProposal>) => {
    const next = { ...draft, ...changes };
    setSetupDraft(replyId, next);
    setDraft(next);
  };

  const renames = (setup: SetupProposal, file: Resource) =>
    !file.titleIsOwn &&
    setup.fileTitles.some((each) => each.resourceId === file.id && each.title !== file.title);
  const renamed = draft.fileTitles.flatMap(({ resourceId, title }) => {
    const file = resources.find((r) => r.id === resourceId);
    return file && (renames(proposal, file) || renames(opened, file)) ? [{ file, title }] : [];
  });
  return (
    <div className="setup-label">
      <div className="setup-lines">
        <Line
          label={t`Project`}
          value={draft.name}
          maxLength={PROJECT_NAME_MAX_CHARS}
          disabled={disabled}
          onChange={(name) => change({ name })}
          className="setup-name"
        />
        <Line
          label={t({ message: 'Purpose', comment: 'What a project is for' })}
          value={draft.purpose}
          maxLength={PROJECT_PURPOSE_MAX_CHARS}
          disabled={disabled}
          onChange={(purpose) => change({ purpose })}
          className="setup-text"
        />
        {hasNote ? (
          <Line
            label={t({ message: 'How to help', comment: 'How Fairuz should work in a project' })}
            value={draft.tutorNote}
            maxLength={PROJECT_TUTOR_NOTE_MAX_CHARS}
            disabled={disabled}
            onChange={(tutorNote) => change({ tutorNote })}
            className="setup-text"
          />
        ) : null}
        {renamed.length > 0 ? (
          <FileNames
            files={renamed}
            disabled={disabled}
            onChange={(id, title) =>
              change({
                fileTitles: draft.fileTitles.map((each) =>
                  each.resourceId === id ? { ...each, title } : each,
                ),
              })
            }
          />
        ) : null}
      </div>
    </div>
  );
}

/** Other titles for files, each to be changed where it stands, over the one it has. */
export function FileNames({
  files,
  disabled,
  onChange,
}: {
  files: ReadonlyArray<{ file: Resource; title: string }>;
  disabled: boolean;
  onChange: (fileId: string, title: string) => void;
}) {
  const { t } = useLingui();
  const label = t({ message: 'Files', context: 'sidebar section' });
  return (
    <>
      <span aria-hidden>{label}</span>
      <ul aria-label={label}>
        {files.map(({ file, title }) => (
          <li key={file.id}>
            <Field
              label={t`File name`}
              value={title}
              maxLength={FILE_TITLE_MAX_CHARS}
              disabled={disabled}
              onChange={(next) => onChange(file.id, next)}
              className="setup-text"
            />
            <p className="truncate text-xs text-stone-500">
              <bdi className="fairuz-title-line">{file.title}</bdi>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A setup that can't be changed here anymore. */
export function SetupSummary({ name, purpose }: Pick<Project, 'name' | 'purpose'>) {
  return (
    <div>
      <p dir="auto" className="font-semibold text-stone-950">
        {name}
      </p>
      <p dir="auto" className="text-stone-700">
        {purpose}
      </p>
    </div>
  );
}

/** What the learner can do next, in a chat with nothing in it yet. */
export function StartRows({
  starts,
  disabled,
  onStart,
}: {
  starts: readonly ProjectStart[];
  disabled: boolean;
  onStart: (start: ProjectStart) => void;
}) {
  const { t } = useLingui();
  return (
    <ul aria-label={t`What you can do next`} className="-mx-1 space-y-0.5 text-sm">
      {starts.map((start) => (
        <li key={start.message}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onStart(start)}
            className="fairuz-row items-start px-2 py-2"
          >
            <ArrowUpIcon size={13} className="mt-[0.2em]" />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block">
                {start.message}
              </span>
              {start.leadsTo ? (
                <span dir="auto" className="block text-xs text-stone-500">
                  {start.leadsTo}
                </span>
              ) : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * What a reply suggests to do next, once files changed what the project covers. What the
 * learner has said since, or another reply replaced, is gone, as in a new chat.
 */
export function NewStarts({
  starts,
  project,
  ...rest
}: {
  starts: readonly ProjectStart[];
  project: Project | null;
  disabled: boolean;
  onStart: (start: ProjectStart) => void;
}) {
  const left = starts.filter(({ message }) => project?.starts.some((s) => s.message === message));
  if (left.length === 0) return null;
  return (
    <div className="pt-1">
      <p aria-hidden className="mb-1 text-xs text-stone-600">
        <Trans>What you can do next</Trans>
      </p>
      <StartRows starts={left} {...rest} />
    </div>
  );
}

/** The proposal in its chat: open until it is accepted or the conversation goes on without it. */
export function SetupCard({
  replyId,
  proposal,
  messages,
  project,
  resources,
  isLast,
  disabled,
  onAccept,
  onStart,
}: {
  replyId: string;
  proposal: SetupProposal;
  /** The chat it is in. */
  messages: readonly ThreadMessage[];
  project: Project | null;
  resources: readonly Resource[];
  /** The learner has not written since. */
  isLast: boolean;
  disabled: boolean;
  onAccept: (setup: SetupChoices, start: ProjectStart | null) => void;
  onStart: (start: ProjectStart) => void;
}) {
  const isAccepted = project?.setupReplyId === replyId;
  if (isLast && !isAccepted) {
    const accept = (start: ProjectStart | null) => onAccept(setupChoices(replyId, proposal), start);
    return (
      <div className="space-y-4">
        <SetupLabel
          replyId={replyId}
          proposal={proposal}
          messages={messages}
          resources={resources}
          disabled={disabled}
        />
        <StartReplies starts={proposal.starts} disabled={disabled} onStart={accept} />
        <Button disabled={disabled} focusableWhenDisabled onClick={() => accept(null)}>
          <Trans comment="Button: keeps the name and purpose the tutor proposes for a project, without starting on anything yet">
            Just keep this setup
          </Trans>
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <SetupSummary {...(isAccepted ? project : proposal)} />
      {isLast ? (
        <StartRows starts={project?.starts ?? []} disabled={disabled} onStart={onStart} />
      ) : null}
    </div>
  );
}
