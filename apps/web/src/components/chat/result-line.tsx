import { Trans } from '@lingui/react/macro';
import { isSamePart, type PluginReport, quizAttachment } from '@fairuz/contracts';
import type { ComponentType, ReactNode } from 'react';
import { itemKind } from '../../plugins/plugins.ts';
import { usePluginName } from '../../plugins/use-plugins.ts';
import { useWorkPlaces } from '../../state/work-places.ts';
import { FileIcon, QuizIcon } from '../ui/icons.tsx';
import { type ChatItem, type SentWith, useChatItems } from './tokens/chat-items.tsx';
import { NamedItem } from './tokens/with-preview.tsx';

type Icon = ComponentType<{ size?: number; className?: string }>;

/**
 * What the tutor was told without the learner saying it: in no message of theirs, and worded
 * like a step of the tutor's. The icon of the item hangs in the margin, where a reply has its sign.
 */
function Line({ icon: ItemIcon, children }: { icon?: Icon | undefined; children: ReactNode }) {
  return (
    <p className="chat-news">
      {ItemIcon ? <ItemIcon size={14} className="chat-news-icon" /> : null}
      {children}
    </p>
  );
}

interface Named {
  icon: Icon;
  /** Pointing at it shows what the tutor was told. */
  name: ReactNode;
}

const NOTHING_NAMED: Partial<Named> = {};

/** The items a message is about, by their names. Null for one that is gone or not known yet. */
function useNamed(sent: SentWith) {
  const items = useChatItems();
  const pluginName = usePluginName();
  const { places } = useWorkPlaces();
  return {
    quiz(): Named | null {
      const itemRef = sent.quizRef && quizAttachment(sent.quizRef);
      const item: ChatItem | null = (itemRef && items?.resolve(itemRef, sent)) ?? null;
      if (!itemRef || item?.kind !== 'quiz') return null;
      return {
        icon: QuizIcon,
        name: <NamedItem item={item} itemRef={itemRef} name={item.quiz.title} />,
      };
    },
    /** What they worked on in this chat. */
    part(): Named | null {
      const { workRef } = sent;
      if (!workRef) return null;
      const itemRef = { kind: 'plugin_item', id: workRef.source.id } as const;
      const item = items?.resolve(itemRef, sent);
      if (item?.kind !== 'plugin_item') return null;
      const title = places.find((place) => isSamePart(place, workRef))?.part?.title;
      return {
        icon: itemKind(item.item)?.icon ?? FileIcon,
        name: <NamedItem item={item} itemRef={itemRef} name={title ?? item.item.title} />,
      };
    },
    report(report: PluginReport): Named | null {
      const itemRef = { kind: 'report', id: report.id } as const;
      const item = items?.resolve(itemRef, sent);
      if (item?.kind !== 'report') return null;
      // From beside a passage it is about no item, so there is only the plugin to name.
      const name = item.item?.title ?? pluginName(report.pluginId);
      return {
        icon: (item.item && itemKind(item.item)?.icon) ?? FileIcon,
        name: <NamedItem item={item} itemRef={itemRef} name={name} isLink={item.item !== null} />,
      };
    },
  };
}

/**
 * The learner finished something, and the tutor goes on from how it went. `isWaiting` while
 * the tutor has not looked at it: it is still in the queue, or no reply came.
 */
export function ResultLine({ sent, isWaiting = false }: { sent: SentWith; isWaiting?: boolean }) {
  const named = useNamed(sent);
  const finished = sent.reports.find(({ about }) => about === 'finished');
  const { icon, name } =
    named.part() ?? named.quiz() ?? (finished && named.report(finished)) ?? NOTHING_NAMED;
  if (isWaiting) {
    return (
      <Line icon={icon}>
        {name ? (
          <Trans comment="What the learner finished, and the tutor has not looked at yet: above the message box, or in a chat where no reply came. What follows is the name of a quiz, an activity or an item of a study plan">
            Finished: {name}
          </Trans>
        ) : (
          <Trans comment="Something the learner finished, and the tutor has not looked at yet">
            Finished
          </Trans>
        )}
      </Line>
    );
  }
  return (
    <Line icon={icon}>
      {sent.workRef && !name ? (
        <Trans comment="A line in a chat, before the tutor’s reply. What they worked on with the tutor, such as an exercise, is gone">
          Fairuz saw that you finished it
        </Trans>
      ) : sent.workRef ? (
        <Trans comment="A line in a chat, before the tutor’s reply. What follows is the name of something they worked on with the tutor, such as an exercise">
          Fairuz saw that you finished {name}
        </Trans>
      ) : name ? (
        <Trans comment="A line in a chat, before the tutor’s reply. What follows is the name of a quiz or an activity">
          Fairuz looked at your result in {name}
        </Trans>
      ) : (
        <Trans comment="A line in a chat, before the tutor’s reply. What it is about is gone">
          Fairuz looked at your result
        </Trans>
      )}
    </Line>
  );
}

/** Whether the tutor was told by Fairuz, and not something the learner put in their message. */
export const isTold = ({ about }: PluginReport) => about === 'happened' || about === 'screen';

/** What went to the tutor along with a message, above it. */
export function NewsLines({ sent }: { sent: SentWith }) {
  const named = useNamed(sent);
  return sent.reports.filter(isTold).map((report) => {
    const { icon, name } = named.report(report) ?? NOTHING_NAMED;
    if (!name) return null;
    return (
      <Line key={report.id} icon={icon}>
        {report.about === 'happened' ? (
          <Trans comment="A line in a chat, above a message of the learner’s. What follows is the name of an activity">
            Fairuz saw what you did in {name}
          </Trans>
        ) : (
          <Trans comment="A line in a chat, above a message of the learner’s. The name is that of an item they had in front of them">
            Fairuz saw {name} on your screen
          </Trans>
        )}
      </Line>
    );
  });
}
