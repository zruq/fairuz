import { Trans } from '@lingui/react/macro';
import {
  type Artifact,
  citationLink,
  isByHeart,
  mistakeMarkdown,
  type MistakePayload,
  type MistakePoint,
} from '@fairuz/contracts';
import { useState } from 'react';
import { useFormatters } from '../../../i18n/format.ts';
import { toChat } from '../../../state/to-chat.ts';
import { ToChatButton } from '../../chat/to-chat.tsx';
import { NoteIcon } from '../../ui/icons.tsx';
import { MenuItem } from '../../ui/menu.tsx';
import { ItemCover } from '../item/item-cover.tsx';
import { MistakeMenu } from './mistake-menu.tsx';
import { MistakePoints } from './mistake-points.tsx';
import { MistakeToDoList } from './mistake-to-do.tsx';
import { OwnWords, type WritingState } from './own-words.tsx';
import { ToKnowByHeart } from './to-know-by-heart.tsx';
import { useMistakeOf } from './use-mistake.ts';
import './mistake.css';

/**
 * A mistake the tutor flagged: each thing that is wrong about one idea, and what to do about
 * it. What was misunderstood is said in the learner's own words, and what is to be known by
 * heart is tried again.
 */
export function MistakeView({
  artifact,
  payload,
  onKeep,
  onCopyToNote,
}: {
  artifact: Artifact;
  payload: MistakePayload;
  /** Something was done on it, so its tab stays. */
  onKeep: () => void;
  onCopyToNote: (markdown: string) => void;
}) {
  const format = useFormatters();
  const mistake = useMistakeOf(artifact);
  const [writing, setWriting] = useState<WritingState>({ isWriting: false, hasUnread: false });
  /** What they uncovered, until they hand something in. */
  const [shown, setShown] = useState<readonly string[]>([]);
  const { points, toDo, check } = payload;
  const byHeart = points.filter(isByHeart);
  const ideas = points.filter((point) => !isByHeart(point));

  // While they write it would only be copied. Then what is left is for them to find first. Plugins go by
  // the same in `isOnItsPage` (`plugins/api/record.ts`), or they show what is covered here.
  const isBusy = writing.isWriting || check?.status === 'pending';
  const isLeft =
    writing.hasUnread ||
    check?.status === 'failed' ||
    (check?.status === 'done' && !check.isUnderstood);
  const isCovered = ({ id, clearedAt }: MistakePoint) =>
    isBusy || (isLeft && clearedAt === null && !shown.includes(id));

  return (
    <div data-words="" className="item-stage flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="item-page">
        <ItemCover
          title={artifact.title}
          about={
            <>
              <span>{format.date(artifact.createdAt, { dateStyle: 'long' })}</span>
              {mistake?.resolved ? (
                <span>
                  <Trans comment="A mistake the learner no longer makes">Put away</Trans>
                </span>
              ) : null}
            </>
          }
          menu={
            <>
              <ToChatButton
                onClick={() =>
                  toChat({
                    kind: 'item',
                    ref: { kind: 'artifact', id: artifact.id },
                    label: artifact.title,
                  })
                }
              />
              <Options artifact={artifact} payload={payload} onCopyToNote={onCopyToNote} />
            </>
          }
        />
        <div className="item-sheet item-rows">
          {ideas.length > 0 ? (
            <MistakePoints
              points={ideas}
              flaggedAt={artifact.createdAt}
              isCovered={isCovered}
              onShow={isBusy ? null : (id) => setShown((before) => [...before, id])}
            />
          ) : null}
          {byHeart.map((point) => (
            <ToKnowByHeart
              key={point.id}
              artifact={artifact}
              point={point}
              mistake={mistake}
              onKeep={onKeep}
            />
          ))}
          <MistakeToDoList artifact={artifact} toDo={toDo} mistake={mistake} />
          {ideas.length > 0 || byHeart.length === 0 ? (
            <OwnWords
              artifact={artifact}
              payload={payload}
              mistake={mistake}
              onKeep={onKeep}
              onWriting={setWriting}
              onHandedIn={() => setShown([])}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Options({
  artifact,
  payload,
  onCopyToNote,
}: {
  artifact: Artifact;
  payload: MistakePayload;
  onCopyToNote: (markdown: string) => void;
}) {
  return (
    <MistakeMenu artifact={artifact}>
      <MenuItem
        onClick={() =>
          onCopyToNote(
            mistakeMarkdown(payload, ({ resourceId, pageNum }) =>
              citationLink(`p. ${pageNum}`, resourceId, pageNum),
            ),
          )
        }
      >
        <NoteIcon size={14} />
        <Trans>Copy to a note</Trans>
      </MenuItem>
    </MistakeMenu>
  );
}
