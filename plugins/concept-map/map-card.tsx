import { Icon, type IconName, Markdown, PageLink, type Tutor, useWords } from 'fairuz';
import { openChat, openMistake, StartChat, ToChat, type TopicRecord } from 'fairuz/next';
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { Rect } from './layout';
import { type ConceptMap, type Idea, type Link, type Place, plainText, sentenceOf } from './map';
import * as words from './words';

/** The last ones. The rest are in the lists of the sidebar, and the card has to stay a small one. */
const MOST_MISTAKES = 2;
const MOST_CHATS = 2;
const WIDTH = 320;
/** From what was picked, and from the edge of the paper. */
const AWAY = 10;
const EDGE = 12;

/** What can be known and done about the idea or the link that was picked, beside it. */
export function MapCard({
  map,
  idea,
  link,
  record,
  isOnPage,
  projectId,
  tutor,
  scroller,
  picked,
  others,
  width,
  takesFocus,
}: {
  map: ConceptMap;
  idea: Idea | null;
  link: Link | null;
  record: TopicRecord | null;
  isOnPage: (place: Place) => boolean;
  projectId: string;
  tutor: Tutor;
  scroller: React.RefObject<HTMLDivElement | null>;
  /** Where it stands on the paper, and the ideas around it. */
  picked: Rect;
  others: readonly { box: Rect; isNear: boolean }[];
  /** Of the paper. */
  width: number;
  takesFocus: boolean;
}) {
  const { say, count } = useWords();
  const card = useRef<HTMLDivElement>(null);
  const cardWidth = Math.min(WIDTH, width - 2 * EDGE);
  const [height, setHeight] = useState(0);
  // What it says of them can come a moment later.
  useLayoutEffect(
    () => setHeight(card.current?.offsetHeight ?? 0),
    [idea, link, record, cardWidth],
  );
  const place = useCardPlace({ scroller, picked, others, width, w: cardWidth, h: height });
  const [focuses] = useState(takesFocus);
  useLayoutEffect(() => {
    if (focuses) card.current?.focus({ preventScroll: true });
  }, [focuses]);

  const nameOf = (id: string) => map.ideas.find((one) => one.id === id)?.name ?? '';
  const pages = (places: readonly Place[]) =>
    places.some(({ fileId }) => fileId) ? (
      <div className="concept-map-card-pages">
        {places.map(({ fileId, page, passage }, i) =>
          fileId ? (
            <PageLink
              // One page can have two passages.
              // oxlint-disable-next-line react/no-array-index-key
              key={i}
              fileId={fileId}
              page={page}
              passage={passage}
              isCurrent={isOnPage({ fileId, page })}
            />
          ) : null,
        )}
      </div>
    ) : null;

  const last = record?.answers.at(-1);
  const question = link
    ? (link.ask ?? say(words.askHow, { from: nameOf(link.from), to: nameOf(link.to) }))
    : '';
  return (
    <div
      ref={card}
      role="dialog"
      aria-label={plainText(idea?.name ?? link?.says ?? '')}
      tabIndex={-1}
      className="fairuz-sheet concept-map-card"
      style={{ width: cardWidth, ...place }}
    >
      {idea ? (
        <>
          <p dir="auto" className="concept-map-card-text">
            <Markdown inline>{idea.gist}</Markdown>
          </p>
          {pages(idea.places)}
          {record ? (
            <div className="concept-map-card-did">
              {record.mistakes.slice(0, MOST_MISTAKES).map(({ id, title, said }) => (
                <CardLink
                  key={id}
                  icon="mistake"
                  title={say(words.openMistake)}
                  onClick={() => openMistake(id)}
                >
                  {said ? say(words.said, { said }) : title}
                </CardLink>
              ))}
              {record.chats.slice(0, MOST_CHATS).map(({ id, title }) => (
                <CardLink
                  key={id}
                  icon="chat"
                  title={say(words.chatAbout)}
                  onClick={() => openChat(id)}
                >
                  {title}
                </CardLink>
              ))}
              {last ? (
                <p>
                  {count(
                    last.isRight ? words.answeredLastRight : words.answeredLastWrong,
                    record.answers.length,
                  )}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="concept-map-card-do">
            <ToChat
              tutor={tutor}
              what={`${idea.name}\n\n${idea.gist}`}
              hasWords
              className="concept-map-card-chat"
            />
            <StartChat
              projectId={projectId}
              message={say(words.quizMeOn, { idea: idea.name })}
              icon="quiz"
            >
              {say(words.quizMe)}
            </StartChat>
          </div>
        </>
      ) : link ? (
        <>
          <p dir="auto" className="concept-map-card-text concept-map-card-sentence">
            <Markdown inline>{sentenceOf(map, link)}</Markdown>
          </p>
          {pages(link.place ? [link.place] : [])}
          <StartChat
            projectId={projectId}
            message={question}
            icon="chat"
            className="concept-map-card-ask"
          >
            <span dir="auto">
              <Markdown inline>{question}</Markdown>
            </span>
          </StartChat>
        </>
      ) : null}
    </div>
  );
}

const CardLink = ({
  icon,
  title,
  onClick,
  children,
}: {
  icon: IconName;
  title: string;
  onClick: () => void;
  children: string;
}): ReactNode => (
  <button type="button" title={title} onClick={onClick} className="concept-map-card-link">
    <Icon name={icon} size={13} />
    <span dir="auto" className="fairuz-link">
      <Markdown inline>{children}</Markdown>
    </span>
  </button>
);

/**
 * Where the card covers least of what goes with what was picked: under it, over it or beside it, in
 * sight, and never on it. Where there is no such place, it goes under it and the map moves up.
 */
function useCardPlace({
  scroller,
  picked,
  others,
  width,
  w,
  h,
}: {
  scroller: React.RefObject<HTMLDivElement | null>;
  picked: Rect;
  others: readonly { box: Rect; isNear: boolean }[];
  width: number;
  w: number;
  h: number;
}): CSSProperties {
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  /** How far the map has to go for it, once the card is there and there is so much to scroll. */
  const [scrollTop, setScrollTop] = useState<number | null>(null);
  // The boxes are new ones each time the map is drawn, and mostly the same.
  const about = JSON.stringify([picked, others, width, w, h]);
  useLayoutEffect(() => {
    const scroll = scroller.current;
    if (!scroll || h === 0) return;
    const covered = (x: number, y: number, one: Rect): number =>
      Math.max(0, Math.min(x + w, one.x + one.w) - Math.max(x, one.x)) *
      Math.max(0, Math.min(y + h, one.y + one.h) - Math.max(y, one.y));
    const across = (x: number) => Math.max(EDGE, Math.min(width - w - EDGE, x));
    const [middle, level] = [picked.x + picked.w / 2 - w / 2, picked.y + picked.h / 2 - h / 2];
    const [under, over] = [picked.y + picked.h + AWAY, picked.y - AWAY - h];
    const right = picked.x + picked.w - w;
    const [low, high] = [scroll.scrollTop + 8, scroll.scrollTop + scroll.clientHeight - 8 - h];
    const tried: [x: number, y: number, cost: number][] = [
      [middle, under, 0],
      [picked.x, under, 200],
      [right, under, 200],
      [middle, over, 400],
      [picked.x, over, 600],
      [right, over, 600],
      [picked.x + picked.w + AWAY, level, 900],
      [picked.x - AWAY - w, level, 900],
    ];
    const possible = tried.flatMap(([wantedX, wantedY, cost]) => {
      const x = across(wantedX);
      const y = Math.max(low, Math.min(high, wantedY));
      if (low > high || covered(x, y, picked) > 0) return [];
      const cover = others.reduce(
        (sum, { box, isNear }) => sum + covered(x, y, box) * (isNear ? 4 : 1),
        0,
      );
      return [{ left: x, top: y, cost: cost + cover + (y === wantedY ? 0 : 3000) }];
    });
    if (possible.length > 0) {
      const { left, top } = possible.reduce((a, b) => (b.cost < a.cost ? b : a));
      setPlace({ left, top });
      setScrollTop(null);
      return;
    }
    setPlace({ left: across(middle), top: under });
    // All of it if that fits, and what was picked in any case.
    const top = Math.min(under + h + 8 - scroll.clientHeight, picked.y - 8);
    const isUnder = top > scroll.scrollTop;
    setScrollTop(isUnder ? top : picked.y < scroll.scrollTop ? picked.y - 8 : null);
    // It stays there while the map is scrolled.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [about]);
  useLayoutEffect(() => {
    if (scrollTop !== null && scroller.current) scroller.current.scrollTop = scrollTop;
  }, [scrollTop, scroller]);
  // It has the focus from the start, which something hidden can't have.
  return place ?? { opacity: 0, left: 0, top: 0 };
}
