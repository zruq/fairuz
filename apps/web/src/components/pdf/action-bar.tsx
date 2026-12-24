import { Trans, useLingui } from '@lingui/react/macro';
import type { CaptureKind, NormalizedBBox, NotePage } from '@fairuz/contracts';
import { type RefObject, useEffect, useState } from 'react';
import { NoteTargetItems } from '../notes/note-target-items.tsx';
import { type StudyAid, usePassageAids } from '../../state/use-study-aids.ts';
import { studyAidIcon } from '../primitive-icons.ts';
import { Button } from '../ui/button.tsx';
import {
  ChatIcon,
  CheckIcon,
  CopyIcon,
  CropIcon,
  HighlightIcon,
  MoreIcon,
  NoteIcon,
  NuqtaIcon,
} from '../ui/icons.tsx';
import { TIGHT } from '../ui/fit-bar.ts';
import { MenuItem, MenuPopup, MenuRoot, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import type { HighlightActions } from './use-highlight-actions.ts';
import {
  type OpenedPassage,
  PassageActionButton,
  PassageCard,
} from '../../plugins/passage-actions.tsx';
import type { Passage } from '../../plugins/plugin.ts';
import { usePassageButtons } from '../../plugins/use-plugins.ts';
import { usePlaceBeside } from './use-place-beside.ts';

/** A selection that is not saved yet, or a saved highlight: the bar is the same for both. */
export interface BarTarget {
  captureKind: CaptureKind;
  bbox: NormalizedBBox;
  /** The last line of a text highlight. */
  lastLine: NormalizedBBox | undefined;
  text: string;
  /** `byTutor`: a mark that is not the learner's own. `onlyAsked`: no highlight. */
  saved: {
    hasNote: boolean;
    threadId: string | null;
    byTutor: boolean;
    onlyAsked: boolean;
  } | null;
}

interface ActionBarProps {
  target: BarTarget;
  viewport: RefObject<HTMLElement | null>;
  /** One action at a time. The buttons keep the focus meanwhile, which `disabled` would drop. */
  busy: boolean;
  /** A chat is open, and this is not in its message box yet. */
  canAddToChat: boolean;
  notePages: HighlightActions['notePages'];
  /** What plugins get of it, once a button of theirs is pressed. */
  passageOf: () => Passage;
  onToggleSaved: () => void;
  onKeepMark: () => void;
  onNote: () => void;
  onAsk: () => void;
  onAddToChat: () => void;
  /** Starts a study aid about it. */
  onAid: (aid: StudyAid) => void;
  onTutorNote: () => void;
  /** `null` for a new page. */
  onCopyToNote: (page: NotePage | null) => void;
}

/** What to do with a passage. Sits under it, or above when that would leave the screen. */
export function ActionBar({
  target,
  viewport,
  busy,
  canAddToChat,
  notePages,
  passageOf,
  onToggleSaved,
  onKeepMark,
  onNote,
  onAsk,
  onAddToChat,
  onAid,
  onTutorNote,
  onCopyToNote,
}: ActionBarProps) {
  const { t } = useLingui();
  const [copied, setCopied] = useState(false);
  const { bbox, lastLine, saved, text } = target;
  const isArea = target.captureKind === 'crop';
  const inChat = Boolean(saved?.threadId);
  const byTutor = saved?.byTutor ?? false;
  /** A highlight. A mark of the tutor's and what was only asked about can still become one. */
  const isMine = saved !== null && !byTutor && !saved.onlyAsked;

  const { ref, style } = usePlaceBeside(bbox, lastLine, viewport);
  const pluginButtons = usePassageButtons();
  const aids = usePassageAids();
  const [opened, setOpened] = useState<OpenedPassage | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => setCopied(false), [text]);

  if (opened) {
    return (
      <PassageCard
        {...opened}
        bbox={bbox}
        lastLine={lastLine}
        viewport={viewport}
        onClose={() => setOpened(null)}
      />
    );
  }
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={t({ message: 'Selection', context: 'PDF selection toolbar' })}
      style={style}
      className={`fairuz-sheet absolute z-20 flex w-max items-center gap-0.5 p-1 ${TIGHT}`}
    >
      {byTutor ? (
        <Button
          variant="ghost"
          icon={<NuqtaIcon size={10} className="text-nuqta" />}
          aria-disabled={busy || undefined}
          aria-pressed
          title={t({ message: 'Click to remove', comment: 'Tooltip on a saved PDF highlight' })}
          onClick={onToggleSaved}
        >
          <Trans comment="A passage the tutor marked in a file">Marked by Fairuz</Trans>
        </Button>
      ) : null}
      <Button
        variant="ghost"
        icon={isArea ? <CropIcon size={14} /> : <HighlightIcon size={14} />}
        aria-disabled={busy || undefined}
        aria-pressed={byTutor ? undefined : isMine}
        title={
          isMine
            ? t({ message: 'Click to remove', comment: 'Tooltip on a saved PDF highlight' })
            : undefined
        }
        onClick={byTutor ? onKeepMark : onToggleSaved}
      >
        {isArea ? (
          isMine ? (
            <Trans context="PDF area">Saved</Trans>
          ) : (
            <Trans context="PDF area">Save</Trans>
          )
        ) : isMine ? (
          <Trans context="PDF highlight">Highlighted</Trans>
        ) : (
          <Trans context="verb">Highlight</Trans>
        )}
      </Button>
      <Button
        variant="ghost"
        icon={<NoteIcon size={14} />}
        aria-disabled={busy || undefined}
        onClick={onNote}
      >
        {saved?.hasNote ? <Trans>Open note</Trans> : <Trans>Add note</Trans>}
      </Button>
      <Button
        variant="ghost"
        icon={<ChatIcon size={14} />}
        aria-disabled={busy || undefined}
        onClick={onAsk}
      >
        {inChat ? <Trans>Open chat</Trans> : <Trans context="ask the tutor">Ask</Trans>}
      </Button>
      {canAddToChat ? (
        <Button
          variant="ghost"
          aria-disabled={busy || undefined}
          title={t`Adds this to the chat that’s open`}
          onClick={onAddToChat}
        >
          <Trans>Add to chat</Trans>
        </Button>
      ) : null}
      <span className="mx-0.5 h-4 w-px bg-tint-over" aria-hidden />
      {text ? (
        <Button
          variant="ghost"
          icon={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          aria-label={copied ? t`Copied` : t`Copy`}
          title={copied ? t`Copied` : t`Copy`}
          onClick={() => {
            void navigator.clipboard.writeText(text).then(() => setCopied(true));
          }}
        />
      ) : null}
      {text
        ? pluginButtons.map((button) => (
            <PassageActionButton
              key={`${button.pluginId}/${button.name}`}
              button={button}
              passageOf={passageOf}
              onOpen={setOpened}
            />
          ))
        : null}
      <MenuRoot>
        <MenuTrigger
          disabled={busy}
          aria-label={t`More actions`}
          title={t`More actions`}
          render={<Button variant="ghost" icon={<MoreIcon size={14} />} />}
        />
        <MenuPopup align="end" className="max-h-80 max-w-64 overflow-y-auto">
          <MenuItem onClick={onTutorNote}>
            <NuqtaIcon size={14} className="text-nuqta!" />
            <Trans>Ask for a note</Trans>
          </MenuItem>
          {aids.map((aid) => {
            const Icon = studyAidIcon(aid);
            return (
              <MenuItem key={aid.skillId} onClick={() => onAid(aid)}>
                <Icon size={14} />
                <bdi>{aid.label}</bdi>
                {aid.from ? (
                  <bdi className="ms-auto min-w-0 truncate ps-2 text-2xs text-stone-500">
                    {aid.from}
                  </bdi>
                ) : null}
              </MenuItem>
            );
          })}
          <MenuSeparator />
          <NoteTargetItems targets={notePages} onCopy={onCopyToNote} />
        </MenuPopup>
      </MenuRoot>
    </div>
  );
}
