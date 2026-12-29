import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Artifact, Mistake, MistakeToDo } from '@fairuz/contracts';
import type { ReactNode } from 'react';
import type { TextDirection } from '../../../i18n/i18n.ts';
import { directionOfText } from '../../../lib/text-direction.ts';
import { useOpenItemsData } from '../../../state/plugin-items.ts';
import { useStudyAids } from '../../../state/use-study-aids.ts';
import { useArtifactsData } from '../../../state/use-workbench-data.ts';
import { useTabActions } from '../../../state/use-workbench-tabs.ts';
import { iconOfItem } from '../../../state/items-about.ts';
import { artifactIcon, studyAidIcon } from '../../primitive-icons.ts';
import { Button } from '../../ui/button.tsx';
import { BookIcon, FileIcon, QuizIcon } from '../../ui/icons.tsx';
import { Words } from './mistake-parts.tsx';
import { usePagesBeside, usePlaceText, useStartedByMistake } from './use-mistake.ts';

/**
 * What the learner can do about a mistake: what the tutor recommends, and always a quiz. What
 * has to be made is only made once they press it.
 */
export function MistakeToDoList({
  artifact,
  toDo,
  mistake,
}: {
  artifact: Artifact;
  toDo: readonly MistakeToDo[];
  mistake: Mistake | null;
}) {
  const { t } = useLingui();
  const { open, openBeside } = useTabActions();
  const start = useStartedByMistake(artifact);
  const lastQuiz = mistake?.lastQuiz;
  return (
    <section className="mistake-row">
      <h2>
        <Trans comment="Heading over a list of things that help with a mistake: pages to read, an activity, a quiz">
          What you can do
        </Trans>
      </h2>
      <ul className="mistake-to-do">
        {toDo.map((thing, i) => (
          <Thing
            // Two can have the same words; their place tells them apart.
            // oxlint-disable-next-line react/no-array-index-key
            key={i}
            thing={thing}
            artifact={artifact}
            isBusy={start.isBusy}
            onMake={start.make}
            onOpen={(item) => openBeside(item, { kind: 'artifact', id: artifact.id })}
          />
        ))}
        <Row
          icon={<QuizIcon size={14} />}
          isBusy={start.isBusy}
          onClick={start.quizMe}
          end={
            lastQuiz ? (
              <Button
                variant="ghost"
                onClick={() => open({ kind: 'artifact', id: lastQuiz.artifactId })}
              >
                {t({
                  message: `Last quiz: ${ph({ correct: lastQuiz.correct })}/${ph({ total: lastQuiz.total })}`,
                  comment: 'How the last quiz about a mistake went, e.g. “Last quiz: 3/4”',
                })}
              </Button>
            ) : null
          }
        >
          <Trans comment="In a list of things to do about a mistake: starts a quiz on it">
            Answer a few questions on it, in new cases
          </Trans>
        </Row>
      </ul>
    </section>
  );
}

/** One that can't be opened any more, or is of a plugin that is off, is left out. */
function Thing({
  thing,
  artifact: { id, projectId },
  isBusy,
  onMake,
  onOpen,
}: {
  thing: MistakeToDo;
  artifact: Artifact;
  isBusy: boolean;
  onMake: (skillId: string, what: string) => void;
  onOpen: (item: Extract<MistakeToDo, { kind: 'item' }>['item']) => void;
}) {
  const placeText = usePlaceText(projectId);
  const { openReading } = usePagesBeside({ id });
  const aids = useStudyAids().all;
  const { artifacts } = useArtifactsData(projectId);
  const { items } = useOpenItemsData(projectId);
  const what = <Words text={thing.what} />;
  const dir = directionOfText(thing.what);
  switch (thing.kind) {
    case 'read':
      return (
        <Row
          dir={dir}
          icon={<BookIcon size={14} />}
          onClick={() => openReading(thing)}
          place={placeText(thing)}
        >
          {what}
        </Row>
      );
    case 'aid': {
      const aid = aids.find(({ skillId }) => skillId === thing.skillId);
      if (!aid) return null;
      const Icon = studyAidIcon(aid);
      return (
        <Row
          dir={dir}
          icon={<Icon size={14} />}
          isBusy={isBusy}
          onClick={() => onMake(thing.skillId, thing.what)}
        >
          {what}
        </Row>
      );
    }
    case 'item': {
      const saved = artifacts.find((one) => one.id === thing.item.id);
      const item = items.find((one) => one.id === thing.item.id);
      if (!saved && !item) return null;
      const Icon = (saved ? artifactIcon(saved) : item && iconOfItem(item)) ?? FileIcon;
      return (
        <Row dir={dir} icon={<Icon size={14} />} onClick={() => onOpen(thing.item)}>
          {what}
        </Row>
      );
    }
  }
}

function Row({
  dir,
  icon,
  place,
  end,
  isBusy = false,
  onClick,
  children,
}: {
  /** That of its words, when they are not the window's. */
  dir?: TextDirection;
  icon: ReactNode;
  /** The page it leads to. */
  place?: string;
  /** What else there is, such as how it went last time. */
  end?: ReactNode;
  isBusy?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <li>
      <button type="button" dir={dir} disabled={isBusy} onClick={onClick}>
        {icon}
        <span dir="auto">{children}</span>
        {place ? (
          <i>
            <bdi>{place}</bdi>
          </i>
        ) : null}
      </button>
      {end}
    </li>
  );
}
