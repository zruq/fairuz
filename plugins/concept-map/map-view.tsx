import {
  Button,
  Icon,
  type ItemViewProps,
  Markdown,
  openFile,
  PageLink,
  useContents,
  useFiles,
  useWords,
} from 'fairuz';
import { useOpenedPages, useTopics } from 'fairuz/next';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './concept-map.css';
import type { LaidOut, Spots } from './arrange';
import { type LayoutIdea, layoutMap, type LayoutOptions, type Rect } from './layout';
import {
  type Arranged,
  type ConceptMap,
  fileOf,
  type Idea,
  type Link,
  mapIn,
  pairOf,
  type Place,
  plainText,
  sentenceOf,
  topicOf,
  withArranged,
} from './map';
import { MapCard } from './map-card';
import { partAt, type Part, partsOf } from './parts';
import {
  ALL,
  askForNext,
  comesIn,
  comesOnScreen,
  inSight,
  lookUp,
  resume,
  setSight,
  showAll,
  type Sight,
  sightOf,
  usePlace,
  useSight,
} from './sight';
import { type Held, useMoving } from './use-moving';
import * as words from './words';

/** What was picked: an idea by its id, or a link by the pair it is between. */
export type Chosen = { idea: string } | { link: string };

/** How a map was left. By item, for as long as the window is open: a tab behind another is gone. */
const left = new Map<string, Left>();
interface Left {
  chosen: Chosen | null;
  scrollTop: number;
  /** Beside a book it is laid out otherwise, so the place in it means nothing in a tab. */
  isNarrow: boolean;
  /** The page that it went along to last. */
  followed: number | null;
  /** The same for the turn of the tutor's. Null when it has to go there again. */
  turn: number | null;
}

/** Beside a book there is no room for a margin. */
const NARROW = 640;
const MARGIN = 136;
/** More links than these have their words only where the learner looks, or they would be a text. */
const MOST_WORDS = 24;
const LIT_MS = 4000;
const SETTLE_MS = 450;
/** With fewer ideas than these there is nothing to go through one by one. */
const FEWEST_TO_WALK = 4;

interface Size {
  w: number;
  h: number;
}
/** A map with the places of all that is on it, drawn as one. */
interface Laid extends LaidOut {
  map: ConceptMap;
  parts: readonly Part[];
  words: readonly Size[];
  width: number;
  isNarrow: boolean;
}

/** A map, drawn on the paper under its cover: what is in it, and the way into the book. */
export function MapView({
  item: { id, projectId },
  data,
  readOnly,
  onChange,
  onReady,
  header,
  subtitle,
  tutor,
}: ItemViewProps<ConceptMap>) {
  const { say, direction } = useWords();
  const isRtl = direction === 'rtl';
  const [map, setMap] = useState(() => mapIn(data));
  const latest = useRef(map);
  latest.current = map;
  const sight = useSight(id);
  /** What can be seen of it: all of it, unless the tutor goes through it with them. */
  const seen = useMemo(() => inSight(map, sight), [map, sight]);
  const isPartly = seen !== map;
  /** How much of it was in sight when they left in the middle. */
  const place = usePlace(id);
  const seenThen = useMemo(() => place && inSight(map, place), [map, place]);
  const isLeft = !isPartly && !sight.isLed && seenThen !== null && seenThen !== map;
  /** The tutor shows something on it, so the pages that are turned take it nowhere. */
  const isShowing = isPartly || sight.isLed || sight.covered.size > 0;
  const [chosen, setChosen] = useState<Chosen | null>(() => {
    const before = left.get(id)?.chosen ?? null;
    // The tutor can have taken it off meanwhile.
    return canBeOpen(map, sight, before) ? before : null;
  });
  const [hovered, setHovered] = useState<Chosen | null>(null);
  /** What the tutor has just put on it. */
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  const [sightBefore, setSightBefore] = useState(sight);
  if (sightBefore !== sight) {
    setSightBefore(sight);
    // All of it at once is nothing new.
    setArrived(isShowing ? comesIn(map, sightBefore, sight) : new Set());
    const stays = (one: Chosen | null) => (canBeOpen(map, sight, one) ? one : null);
    setChosen(stays);
    setHovered(stays);
  }
  useEffect(() => comesOnScreen(id), [id]);

  const files = useFiles(projectId);
  const fileId = useMemo(() => fileOf(map), [map]);
  const file = files.find((one) => one.id === fileId);
  const page = file?.page ?? null;
  const contents = useContents(projectId, fileId);
  const parts = useSame(partsOf(map, files, contents));
  const wasOpened = useOpened(map, fileId, page);
  const topics = useMemo(() => map.ideas.map(topicOf), [map]);
  const records = useTopics(projectId, topics);

  const scroller = useRef<HTMLDivElement>(null);
  const measured = useRef<HTMLDivElement>(null);
  const laid = useLaid({ map, parts, scroller, measured });

  // ─── What the tutor changes, and what it is told ───
  const shown = useRef(chosen);
  shown.current = chosen;
  const isHolding = useRef(false);
  useLayoutEffect(() => {
    onReady({
      show: (after, before) => {
        // How they have it arranged stays, whatever else is on it now.
        const next = withArranged(mapIn(after), latest.current.arranged);
        latest.current = next;
        setMap(next);
        setArrived(whatIsNew(mapIn(before), next));
        // What was open or pointed at can be gone. It must not open by itself if it comes back.
        const stays = (one: Chosen | null) => (canBeOpen(next, sightOf(id), one) ? one : null);
        setChosen(stays);
        setHovered(stays);
        return next;
      },
      usesEscape: () => shown.current !== null || isHolding.current,
    });
    return () => onReady(null);
  }, [onReady, id]);
  useEffect(() => {
    if (arrived.size === 0) return;
    const timer = window.setTimeout(() => setArrived(new Set()), LIT_MS);
    return () => window.clearTimeout(timer);
  }, [arrived]);

  /** They opened the card just now. One that was open when they left takes the focus from nobody. */
  const takesFocus = useRef(false);
  const pick = (one: Chosen | null) => {
    takesFocus.current = one !== null;
    setChosen(one);
    // They went on to something else, and the tutor leads nowhere.
    if (one && !isShowing && sight.lookedUp.size > 0) setSight(id, ALL);
  };

  // ─── What the learner moves ───
  /** How it was before each move, for Ctrl+Z. */
  const before = useRef<(Arranged | undefined)[]>([]);
  const [isTidied, setIsTidied] = useState(false);
  const [isSettling, setIsSettling] = useState(false);
  useEffect(() => {
    if (!isSettling) return;
    const timer = window.setTimeout(() => setIsSettling(false), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [isSettling, map]);
  const arrange = (arranged: Arranged | undefined) => {
    const next = withArranged(latest.current, arranged);
    latest.current = next;
    setMap(next);
    setIsSettling(true);
    setIsTidied(false);
    onChange(() => next);
  };
  const change = (arranged: Arranged | undefined) => {
    before.current = [...before.current.slice(-49), latest.current.arranged];
    arrange(arranged);
  };
  const undo = () => {
    if (before.current.length > 0) arrange(before.current.pop());
  };
  const moving = useMoving({
    laid,
    saved: spotsFor(map.arranged, laid?.isNarrow ?? false),
    room: { before: laid?.isNarrow ? 18 : 24 + MARGIN, around: laid?.isNarrow ? 18 : 24 },
    scroller,
    isRtl,
    isOff: readOnly,
    onStart: () => pick(null),
    onPut: (spots) =>
      change({ ...latest.current.arranged, [laid?.isNarrow ? 'narrow' : 'wide']: spots }),
  });
  const { held } = moving;
  isHolding.current = held !== null;

  const chosenIdea = chosen && 'idea' in chosen && map.ideas.find((one) => one.id === chosen.idea);
  const chosenLink =
    chosen && 'link' in chosen && map.links.find((one) => pairOf(one) === chosen.link);
  const isOpen = Boolean(chosenIdea || chosenLink);
  const isCovered = (link: Link) => sight.covered.has(pairOf(link));
  const nameOf = (ideaId: string) =>
    plainText(map.ideas.find((one) => one.id === ideaId)?.name ?? '');
  const endsOf = ({ from, to }: Link) => ({ from: nameOf(from), to: nameOf(to) });
  const namesOf = (ideas: readonly Idea[]) => ideas.map(({ name }) => plainText(name)).join(', ');
  const count = { count: seen.ideas.length, all: map.ideas.length };
  const linksIn = (pairs: ReadonlySet<string>) =>
    seen.links.filter((link) => pairs.has(pairOf(link)));
  const sentences = (links: readonly Link[]) =>
    links.map((link) => plainText(sentenceOf(map, link)));
  // They can read what the tutor is told, so what they don’t see is not in it. The list of ideas can
  // be long, and what is at the end may be cut off.
  const onScreen = [
    ...linksIn(sight.covered).map((link) => say(words.withoutWords, endsOf(link))),
    ...sentences(linksIn(sight.lookedUp)).map((link) => say(words.lookedUp, { link })),
    ...(chosenIdea
      ? [
          say(words.chosen, { idea: plainText(chosenIdea.name) }),
          ...sentences(
            seen.links.filter(
              (link) =>
                (link.from === chosenIdea.id || link.to === chosenIdea.id) && !isCovered(link),
            ),
          ),
        ]
      : chosenLink
        ? sentences([chosenLink]).map((idea) => say(words.chosen, { idea }))
        : []),
    ...(isLeft
      ? [
          say(words.leftAt, {
            count: seenThen.ideas.length,
            all: map.ideas.length,
            ideas: namesOf(seenThen.ideas),
          }),
        ]
      : []),
    ...(isPartly || sight.isLed
      ? [
          say(sight.isLed ? words.walking : words.shown, {
            ...count,
            ideas: namesOf(seen.ideas),
          }),
        ]
      : []),
  ].join('\n');
  useEffect(() => {
    tutor.onScreen(onScreen || null);
  }, [tutor, onScreen]);

  const keep = useRef<Left>({
    scrollTop: 0,
    isNarrow: false,
    followed: null,
    turn: ALL.turn,
    ...left.get(id),
    chosen,
  });
  keep.current.chosen = chosen;
  useEffect(() => () => void left.set(id, { ...keep.current }), [id]);

  // ─── Where it is scrolled to ───
  const here = partAt(parts, fileId, page);
  const isNarrow = laid?.isNarrow ?? false;
  /** It is where they left it. The card finds its place by that, so it comes after. */
  const [isBack, setIsBack] = useState(false);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!laid || !element) return;
    if (!isBack) {
      if (keep.current.isNarrow === laid.isNarrow) element.scrollTop = keep.current.scrollTop;
      setIsBack(true);
    }
    const isElsewhere = keep.current.isNarrow !== laid.isNarrow;
    if (isElsewhere) {
      // The book beside it was opened or closed, and everything stands elsewhere now.
      if (isBack) element.scrollTop = 0;
      keep.current.followed = null;
      if (isShowing) keep.current.turn = null;
    }
    keep.current.isNarrow = laid.isNarrow;
    const isFirst = !isBack || isElsewhere;
    const { scrollTop, clientHeight } = element;
    const goTo = (top: number, bottom: number, isAtOnce: boolean) =>
      element.scrollTo({
        // A little of what comes before it stays in sight, and never at the cost of its end.
        top:
          top - Math.max(0, Math.min(120, clientHeight / 5, (clientHeight - (bottom - top)) / 2)),
        behavior:
          isAtOnce || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    const isWithin = (top: number, bottom: number) =>
      top >= scrollTop && bottom <= scrollTop + clientHeight;

    // What the tutor shows comes before the pages, which are not followed while it does.
    const isSameTurn = keep.current.turn === sight.turn;
    keep.current.turn = sight.turn;
    const shows = isSameTurn ? null : spanOfTurn(laid, sight, clientHeight);
    if (isShowing || shows) {
      keep.current.followed = page;
      if (shows && !isWithin(...shows)) goTo(...shows, isFirst);
      return;
    }
    // Beside the book, it goes along with the pages: to what is on the one they turned to.
    if (!laid.isNarrow || page === null || keep.current.followed === page) return;
    const isNew = isFirst || keep.current.followed === null;
    keep.current.followed = page;
    const isOnPage = (place: Place) => place.fileId === fileId && place.page === page;
    // What comes in there. An idea of another chapter can be on that page once more.
    const isFromHere = laid.map.ideas.filter(({ places }) => places[0] && isOnPage(places[0]));
    const isAgain = laid.map.ideas.filter(({ places }) => places.some(isOnPage));
    const inPart = isAgain.filter((idea) => laid.parts[here]?.ideas.includes(idea.id));
    const onPage = [isFromHere, inPart, isAgain].find((ideas) => ideas.length > 0) ?? [];
    if (onPage.length > 0) {
      const span = spanOf(laid, onPage);
      if (!isWithin(...span)) goTo(...span, isNew);
      return;
    }
    const { top, bottom } = laid.layout.bands[here] ?? { top: 0, bottom: Infinity };
    // Of a part that is longer than the window, some is enough.
    if (top < scrollTop + clientHeight - 60 && bottom > scrollTop + 60) return;
    goTo(top, top, isNew);
  }, [laid, isBack, page, here, fileId, sight, isShowing]);

  const heldId = held?.id;
  const lookedAt = useMemo(
    () => (heldId ? { idea: heldId } : isOpen ? chosen : hovered),
    [heldId, isOpen, chosen, hovered],
  );
  /** The same for the map as it is drawn, which can be a moment behind. */
  const drawn = useMemo(() => laid && inSight(laid.map, sight), [laid, sight]);
  const isDrawn = useMemo(
    () =>
      new Set([
        ...(drawn?.ideas ?? []).map((idea) => idea.id),
        ...(drawn?.links ?? []).map(pairOf),
      ]),
    [drawn],
  );
  const { near, lit } = useMemo(() => aroundOf(drawn, lookedAt), [drawn, lookedAt]);
  /** What is talked about now. */
  const isStep = (idea: string) => sight.latest.has(idea);
  const isHere = ({ places }: Idea) =>
    page !== null && places.some((place) => place.fileId === fileId && place.page === page);

  // When what has the focus is taken off the map, the browser gives it to nobody.
  const hasFocus = useRef(false);
  useLayoutEffect(() => {
    if (hasFocus.current && document.activeElement === document.body) {
      scroller.current?.focus({ preventScroll: true });
    }
  }, [laid, isOpen, sight]);

  const pad = isNarrow ? 18 : 24;
  const margin = isNarrow ? 0 : MARGIN;
  /** Where something of the layout stands on the paper: past the margin, on the side it is on. */
  const at = ({ x, y, w, h }: Rect): Rect => ({
    x: isRtl ? laid!.width - pad - margin - x - w : margin + pad + x,
    y: y + pad,
    w,
    h,
  });
  const isOfHeld = ({ from, to }: Link) => held !== null && (from === held.id || to === held.id);
  /** Where an idea is right now: one that is held is under the pointer. */
  const boxOf = (idea: string): Rect => {
    const box = laid!.layout.ideas.get(idea)!;
    return held?.id === idea ? { ...box, x: held.x, y: held.y } : box;
  };
  const point = (one: Chosen) => ({
    onPointerEnter: () => setHovered(one),
    onPointerLeave: () => setHovered(null),
    onFocus: () => setHovered(one),
    onBlur: () => setHovered(null),
  });
  const isQuiet = isNarrow || seen.links.length > MOST_WORDS;
  const flags = new Set(
    map.ideas.filter((_, i) => records[i]?.mistakes.length).map((idea) => idea.id),
  );

  const picked =
    laid && chosenIdea
      ? laid.layout.ideas.get(chosenIdea.id)
      : laid && chosenLink
        ? wordsBox(
            laid,
            laid.map.links.findIndex((one) => pairOf(one) === chosen.link),
          )
        : undefined;
  /** As they stand on the map, for who goes through it with the keyboard. */
  const inPlace = laid
    ? drawn!.ideas.toSorted((a, b) => {
        const [one, other] = [laid.layout.ideas.get(a.id)!, laid.layout.ideas.get(b.id)!];
        // Those of one row have the same middle, but for what is lost in counting.
        const down = one.y + one.h / 2 - other.y - other.h / 2;
        return Math.abs(down) > 1 ? down : one.x - other.x;
      })
    : [];

  return (
    <div
      ref={scroller}
      tabIndex={-1}
      className="concept-map"
      onFocus={() => (hasFocus.current = true)}
      onBlur={() => (hasFocus.current = false)}
      data-narrow={isNarrow || undefined}
      onScroll={(event) => (keep.current.scrollTop = event.currentTarget.scrollTop)}
      onKeyDown={(event) => {
        const isUndo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
        // By the key where the letters are others, such as Arabic ones.
        const isZ = /^[a-z]$/i.test(event.key) ? /z/i.test(event.key) : event.code === 'KeyZ';
        if (isUndo && isZ && !readOnly && before.current.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          undo();
          return;
        }
        if (event.key !== 'Escape' || !isOpen) return;
        event.stopPropagation();
        pick(null);
        // Back to what it was about.
        scroller.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
      }}
    >
      {subtitle && file
        ? createPortal(
            <button type="button" onClick={() => openFile(file.id)}>
              <Icon name="file" size={13} />
              <bdi>{file.title}</bdi>
            </button>,
            subtitle,
          )
        : null}
      {header && (isPartly || sight.isLed)
        ? createPortal(
            <>
              <span className="concept-map-count">{say(words.inSight, count)}</span>
              {sight.isLed ? (
                <Button
                  icon="forward"
                  onClick={() => {
                    askForNext(id);
                    tutor.start(say(words.next));
                  }}
                >
                  {say(words.next)}
                </Button>
              ) : null}
              <Button
                variant="ghost"
                title={sight.isLed && isPartly ? say(words.exitTo) : undefined}
                onClick={() => showAll(id, map)}
              >
                {say(!sight.isLed ? words.showAll : isPartly ? words.exit : words.done)}
              </Button>
            </>,
            header,
          )
        : null}
      {header && isLeft
        ? createPortal(
            <>
              <span className="concept-map-count">
                {say(words.inSight, { count: seenThen.ideas.length, all: map.ideas.length })}
              </span>
              <Button icon="play" onClick={() => resume(id)}>
                {say(words.resume)}
              </Button>
              <Button variant="ghost" onClick={() => tutor.start(say(words.walkMeAgain))}>
                {say(words.startOver)}
              </Button>
            </>,
            header,
          )
        : null}
      {header && !isLeft && !isPartly && !sight.isLed && map.ideas.length >= FEWEST_TO_WALK
        ? createPortal(
            <Button variant="ghost" icon="play" onClick={() => tutor.start(say(words.walkMe))}>
              {say(words.walk)}
            </Button>,
            header,
          )
        : null}
      {laid && map.ideas.length > 0 ? (
        <div
          className="concept-map-paper"
          data-looking={lookedAt ? '' : undefined}
          data-moving={arrived.size > 0 || undefined}
          data-settling={isSettling || undefined}
          data-holding={held ? '' : undefined}
          style={{ height: laid.layout.height + pad * 2 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) pick(null);
          }}
        >
          {held ? <WhereTo laid={laid} held={held} at={at} /> : null}
          <PartNames
            laid={laid}
            top={(y) => y + pad}
            here={here}
            pageName={file?.pageName ?? null}
            isOpened={wasOpened}
            isDrawn={(idea) => isDrawn.has(idea)}
          />
          <svg
            className="concept-map-lines"
            width={laid.width}
            height={laid.layout.height + pad * 2}
            aria-hidden
          >
            <g
              transform={
                isRtl
                  ? `translate(${laid.width - pad - margin},${pad}) scale(-1,1)`
                  : `translate(${margin + pad},${pad})`
              }
            >
              {laid.layout.links.map(({ line, arrow }, i) => {
                const link = laid.map.links[i]!;
                const pair = pairOf(link);
                if (!isDrawn.has(pair) || isOfHeld(link)) return null;
                return (
                  <g
                    key={pair}
                    className="concept-map-line"
                    data-lit={lit.has(pair) || undefined}
                    data-step={isStep(link.from) || isStep(link.to) || undefined}
                    data-new={arrived.has(pair) || undefined}
                  >
                    <path d={line} />
                    <path d={arrow} className="concept-map-arrow" />
                  </g>
                );
              })}
              {held && drawn
                ? drawn.links
                    .filter(isOfHeld)
                    .map((link) => (
                      <path
                        key={pairOf(link)}
                        className="concept-map-tie"
                        d={tieOf(boxOf(link.from), boxOf(link.to))}
                      />
                    ))
                : null}
            </g>
          </svg>
          {inPlace.map((idea) => {
            const isChosen = chosenIdea ? chosenIdea.id === idea.id : false;
            return (
              <button
                key={idea.id}
                type="button"
                className="concept-map-idea"
                aria-expanded={isChosen}
                aria-current={isHere(idea) ? 'page' : undefined}
                aria-description={wasOpened(idea) ? undefined : say(words.notOpened)}
                data-near={near.has(idea.id) || undefined}
                // While the tutor leads, only what it speaks of is tinted.
                data-here={(sight.isLed ? isStep(idea.id) : isHere(idea)) || undefined}
                data-new={arrived.has(idea.id) || undefined}
                data-unopened={!wasOpened(idea) || undefined}
                data-held={held?.id === idea.id || undefined}
                aria-keyshortcuts={readOnly ? undefined : MOVE_KEYS}
                style={boxStyle(at(boxOf(idea.id)))}
                onClick={() => {
                  if (!moving.hasMoved()) pick(isChosen ? null : { idea: idea.id });
                }}
                onPointerDown={moving.onPointerDown(idea.id)}
                onKeyDown={moving.onKeyDown(idea.id)}
                {...point({ idea: idea.id })}
                onPointerEnter={(event) => {
                  moving.onPointerEnter(event);
                  setHovered({ idea: idea.id });
                }}
              >
                <IdeaName idea={idea} />
                {flags.has(idea.id) ? (
                  <span className="concept-map-flag" title={say(words.openMistake)}>
                    <Icon name="mistake" size={10} />
                  </span>
                ) : null}
              </button>
            );
          })}
          {laid.map.links.map((link, i) => {
            const pair = pairOf(link);
            if (!isDrawn.has(pair) || isOfHeld(link)) return null;
            const isAsked = isCovered(link);
            const isChosen = chosenLink ? pairOf(chosenLink) === pair : false;
            const isSpokenOf =
              isAsked ||
              sight.uncovered.has(pair) ||
              sight.lookedUp.has(pair) ||
              isStep(link.from) ||
              isStep(link.to);
            const isOnPage = laid.map.ideas.some(
              (idea) => (idea.id === link.from || idea.id === link.to) && isHere(idea),
            );
            return (
              <button
                key={pair}
                type="button"
                className="concept-map-says"
                aria-expanded={isChosen}
                aria-label={
                  isAsked ? say(words.askHow, endsOf(link)) : plainText(sentenceOf(laid.map, link))
                }
                data-covered={isAsked || undefined}
                data-lit={lit.has(pair) || undefined}
                data-new={arrived.has(pair) || undefined}
                data-quiet={(isQuiet && !lit.has(pair) && !isOnPage && !isSpokenOf) || undefined}
                style={boxStyle(at(wordsBox(laid, i)))}
                onClick={() => {
                  // Who can't think of it looks, and the next click opens its card.
                  if (isAsked) lookUp(id, pair);
                  else pick(isChosen ? null : { link: pair });
                }}
                {...point({ link: pair })}
              >
                <LinkWords link={link} />
              </button>
            );
          })}
          {picked && isBack ? (
            <MapCard
              key={JSON.stringify(chosen)}
              map={map}
              idea={chosenIdea || null}
              link={chosenLink || null}
              record={chosenIdea ? (records[map.ideas.indexOf(chosenIdea)] ?? null) : null}
              isOnPage={(place) => place.fileId === fileId && place.page === page}
              projectId={projectId}
              tutor={tutor}
              scroller={scroller}
              picked={at(picked)}
              others={[...laid.layout.ideas].flatMap(([of, box]) =>
                !isDrawn.has(of) || (chosenIdea && of === chosenIdea.id)
                  ? []
                  : [{ box: at(box), isNear: near.has(of) }],
              )}
              width={laid.width}
              takesFocus={takesFocus.current}
            />
          ) : null}
        </div>
      ) : null}
      {!readOnly && (map.arranged || isTidied) ? (
        <div className="concept-map-corner">
          <div className="fairuz-sheet">
            <Button
              variant="ghost"
              icon={isTidied ? undefined : 'again'}
              title={isTidied ? undefined : say(words.tidyTo)}
              onClick={() => {
                if (isTidied) {
                  undo();
                  return;
                }
                change(undefined);
                setIsTidied(true);
              }}
            >
              {say(isTidied ? words.undoTidy : words.tidy)}
            </Button>
          </div>
        </div>
      ) : null}
      {map.ideas.length === 0 ? (
        <p className="concept-map-nothing">{say(words.nothingYet)}</p>
      ) : null}
      {/* Out of sight, as they are set, to know how much room each takes. */}
      <div ref={measured} className="concept-map-measure" aria-hidden inert>
        {map.ideas.map((idea) => (
          <div key={idea.id} data-idea={idea.id}>
            <IdeaName idea={idea} />
          </div>
        ))}
        {map.links.map((link) => (
          <div key={pairOf(link)} data-link={pairOf(link)}>
            <LinkWords link={link} />
          </div>
        ))}
        {parts.map((part, i) => (
          // They are in the order of the book, and nothing else tells two without a name apart.
          // oxlint-disable-next-line react/no-array-index-key
          <div key={i} data-part={i} className="concept-map-part">
            <span className="concept-map-part-name">{part.name ?? 'p. 1'}</span>
            <span className="concept-map-part-note">{say(words.page, { page: '1' })}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where the words of a link stand. */
const wordsBox = ({ layout, words: sizes }: Laid, i: number): Rect => {
  const [{ x, y }, { w, h }] = [layout.links[i]!.words, sizes[i]!];
  return { x: x - w / 2, y: y - h / 2, w, h };
};
const isOn = (map: ConceptMap, one: Chosen | null): boolean =>
  one !== null &&
  ('idea' in one
    ? map.ideas.some(({ id }) => id === one.idea)
    : map.links.some((link) => pairOf(link) === one.link));

type Span = readonly [top: number, bottom: number];
const spanOf = ({ layout }: Laid, ideas: readonly Idea[]): Span => {
  const boxes = ideas.map((idea) => layout.ideas.get(idea.id)!);
  return [Math.min(...boxes.map(({ y }) => y)), Math.max(...boxes.map(({ y, h }) => y + h))];
};

/** Where the map goes with a call of the tutor's: to as much of the step as there is room for. */
function spanOfTurn(laid: Laid, sight: Sight, room: number): Span | null {
  const { ideas, links } = inSight(laid.map, sight);
  const endsOf = (some: readonly Link[]) =>
    ideas.filter(({ id }) => some.some(({ from, to }) => id === from || id === to));
  const about = links.filter((link) => sight.about.has(pairOf(link)));
  const latest = ideas.filter(({ id }) => sight.latest.has(id));
  // Of a part that is shown at once, all of it.
  const step = latest.length > 0 || about.length > 0 || !sight.ideas ? latest : ideas;
  const around = links.filter(({ from, to }) => step.some(({ id }) => id === from || id === to));
  const newEnds = endsOf(about).filter((idea) => latest.includes(idea));
  const spans = [
    [...step, ...endsOf([...about, ...around])],
    [...step, ...endsOf(about)],
    // What they are asked about comes before the rest, and of two ends far apart the new one.
    endsOf(about),
    newEnds,
  ]
    .filter((some) => some.length > 0)
    .map((some) => spanOf(laid, some));
  const fits = spans.find(([top, bottom]) => bottom - top < room * 0.9);
  if (fits) return fits;
  const [first] = about;
  if (!first || newEnds.length > 0) return spans.at(-1) ?? null;
  const { y, h } = wordsBox(
    laid,
    laid.map.links.findIndex((link) => pairOf(link) === pairOf(first)),
  );
  return [y, y + h];
}

/** Its card says all of it, so neither for what is hidden nor for a link whose words are asked for. */
const canBeOpen = (map: ConceptMap, sight: Sight, one: Chosen | null): boolean =>
  isOn(inSight(map, sight), one) && !(one && 'link' in one && sight.covered.has(one.link));

const MOVE_KEYS = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';

/** Until they arrange it beside the book, it stands there as they have it elsewhere. */
const spotsFor = ({ wide, narrow }: Arranged = {}, isNarrow: boolean): Spots =>
  (isNarrow ? (narrow ?? wide) : wide) ?? {};

/** While an idea is held: how far it can go, and the place that it goes to. */
function WhereTo({ laid, held, at }: { laid: Laid; held: Held; at: (box: Rect) => Rect }) {
  const { w, h } = laid.layout.ideas.get(held.id)!;
  const [top, bottom] = held.reach;
  return (
    <>
      <div
        className="concept-map-reach"
        style={boxStyle(
          at({ x: -8, y: top - 6, w: laid.options.width + 16, h: bottom - top + 12 }),
        )}
      />
      <div
        className="concept-map-place"
        style={boxStyle(at({ x: held.middle - w / 2, y: held.target.y - h / 2, w, h }))}
      />
    </>
  );
}

/** Straight from the edge of one to the edge of the other. */
function tieOf(a: Rect, b: Rect): string {
  const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2];
  const [dx, dy] = [bx - ax, by - ay];
  const share = ({ w, h }: Rect) =>
    Math.min((w / 2 + 3) / Math.max(1, Math.abs(dx)), (h / 2 + 3) / Math.max(1, Math.abs(dy)));
  const [start, end] = [share(a), 1 - share(b)];
  // One lies on the other.
  if (start >= end) return '';
  return `M${ax + dx * start},${ay + dy * start}L${ax + dx * end},${ay + dy * end}`;
}

const boxStyle = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });

const IdeaName = ({ idea }: { idea: Idea }) => (
  <span className="concept-map-idea-name" dir="auto">
    <Markdown inline>{idea.name}</Markdown>
  </span>
);
const LinkWords = ({ link }: { link: Link }) => (
  <span className="concept-map-says-words" dir="auto">
    <Markdown inline>{link.says}</Markdown>
  </span>
);

/** The parts of the book beside their rows, like a table of contents. */
function PartNames({
  laid: { map, parts, layout, isNarrow },
  top,
  here,
  pageName,
  isOpened,
  isDrawn,
}: {
  laid: Laid;
  top: (y: number) => number;
  here: number;
  pageName: string | null;
  isOpened: (idea: Idea) => boolean;
  isDrawn: (idea: string) => boolean;
}): ReactNode {
  const { say } = useWords();
  // Two small parts can share a row. Then their names stand under each other.
  const drawn = [...parts.entries()].filter(([, part]) => part.ideas.some(isDrawn));
  const rows = Map.groupBy(drawn, ([i]) => {
    const { top: head, firstRow } = layout.bands[i]!;
    return isNarrow ? head : firstRow;
  });
  return [...rows].map(([y, its]) => (
    <div key={y} className="concept-map-parts" style={{ top: top(y) }}>
      {its.map(([i, part]) => {
        const isAhead = !part.ideas.some((id) => isOpened(map.ideas.find((one) => one.id === id)!));
        const note =
          i === here && pageName
            ? say(words.here, { page: pageName })
            : isAhead
              ? say(words.notOpened)
              : part.name && part.pageName
                ? say(words.page, { page: part.pageName })
                : null;
        const { fileId, page } = part;
        return (
          <div
            key={i}
            // By the first words in it, which are its name.
            dir="auto"
            className="concept-map-part"
            data-here={i === here || undefined}
            data-unopened={isAhead || undefined}
          >
            {part.name && fileId && page ? (
              <button
                type="button"
                className="concept-map-part-name"
                onClick={() => openFile(fileId, page)}
              >
                {part.name}
              </button>
            ) : fileId && page ? (
              <PageLink fileId={fileId} page={page} />
            ) : null}
            {note ? <bdi className="concept-map-part-note">{note}</bdi> : null}
          </div>
        );
      })}
    </div>
  ));
}

/** The ideas and links that go with one of them, itself included. */
function aroundOf(map: ConceptMap | null, one: Chosen | null) {
  const near = new Set<string>();
  const lit = new Set<string>();
  if (map && one && 'idea' in one) near.add(one.idea);
  for (const link of map?.links ?? []) {
    const isIt =
      one && ('idea' in one ? [link.from, link.to].includes(one.idea) : pairOf(link) === one.link);
    if (!isIt) continue;
    lit.add(pairOf(link));
    near.add(link.from).add(link.to);
  }
  return { near, lit };
}

/** The ideas and links that were not on it before, or read otherwise. */
function whatIsNew(before: ConceptMap, after: ConceptMap): ReadonlySet<string> {
  const names = new Map(before.ideas.map((idea) => [idea.id, idea.name]));
  const says = new Map(before.links.map((link) => [pairOf(link), link.says]));
  return new Set([
    ...after.ideas.filter((idea) => names.get(idea.id) !== idea.name).map((idea) => idea.id),
    ...after.links.filter((link) => says.get(pairOf(link)) !== link.says).map(pairOf),
  ]);
}

/** The one from before, for as long as it says the same: each page that is turned makes a new one. */
function useSame<T>(value: T): T {
  const [same, setSame] = useState(value);
  if (same === value || JSON.stringify(same) === JSON.stringify(value)) return same;
  setSame(value);
  return value;
}

/**
 * Whether the pages of an idea were open. All of them count as that until one is: somebody who reads
 * on paper gets a map without a difference between them.
 */
function useOpened(map: ConceptMap, fileId: string | undefined, page: number | null) {
  const pages = useOpenedPages(fileId);
  return useMemo(() => {
    const wasOpen = ({ places }: Idea) =>
      places.some((place) => place.page === page || pages?.has(place.page));
    const isInFile = (idea: Idea) => idea.places.some((place) => place.fileId === fileId);
    const isKnown =
      pages !== undefined && map.ideas.some((idea) => isInFile(idea) && wasOpen(idea));
    return (idea: Idea) => !isKnown || !isInFile(idea) || wasOpen(idea);
  }, [map, fileId, page, pages]);
}

/** Lays the map out again whenever its words, the parts or the room for it are others. */
function useLaid({
  map,
  parts,
  scroller,
  measured,
}: {
  map: ConceptMap;
  parts: readonly Part[];
  scroller: React.RefObject<HTMLDivElement | null>;
  measured: React.RefObject<HTMLDivElement | null>;
}): Laid | null {
  const [laid, setLaid] = useState<Laid | null>(null);
  const [room, setRoom] = useState<Size | null>(null);
  /** Counts up when a font came in that something on it is set in. */
  const [fonts, setFonts] = useState(0);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const read = () => {
      const [w, h] = [element.clientWidth, element.clientHeight];
      setRoom((before) => (before?.w === w && before.h === h ? before : { w, h }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    const setAgain = () => setFonts((count) => count + 1);
    document.fonts?.addEventListener('loadingdone', setAgain);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', setAgain);
    };
  }, [scroller]);

  useLayoutEffect(() => {
    const root = measured.current;
    if (!root || !room || room.w === 0) return;
    const isNarrow = room.w < NARROW;
    // It says how wide a name may get.
    root.toggleAttribute('data-narrow', isNarrow);
    const range = document.createRange();
    const sizeOf = (element: Element): Size => {
      // Its lines, and not the box around them, which is as wide as they may get.
      range.selectNodeContents(
        element.querySelector('.concept-map-idea-name, .concept-map-says-words') ?? element,
      );
      const { width, height } = range.getBoundingClientRect();
      return { w: Math.ceil(width), h: Math.ceil(height) };
    };
    const sizes = (name: string) =>
      new Map(
        [...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].map((element) => [
          element.dataset[name]!,
          sizeOf(element),
        ]),
      );
    const [ideas, links] = [sizes('idea'), sizes('link')];
    const bandOf = new Map(parts.flatMap((part, i) => part.ideas.map((id) => [id, i] as const)));
    const order = parts.flatMap((part) => part.ideas);
    const saysSizes = map.links.map((link) => {
      const { w, h } = links.get(pairOf(link)) ?? { w: 0, h: 0 };
      return { w: w + 12, h: h + 4 };
    });
    // A change of the map reaches the parts first, and the rest with the next one.
    if (order.length !== map.ideas.length || order.some((id) => !ideas.has(id))) return;
    const pad = isNarrow ? 18 : 24;
    const spots = spotsFor(map.arranged, isNarrow);
    const laidOut = {
      ideas: order.map((id): LayoutIdea => {
        const { w, h } = ideas.get(id)!;
        const spot = Object.hasOwn(spots, id) ? spots[id] : undefined;
        return { id, band: bandOf.get(id)!, w: w + 28, h: h + 14, ...(spot && { spot }) };
      }),
      links: map.links.map(({ from, to }, i) => ({ from, to, ...saysSizes[i]! })),
      options: {
        width: room.w - (isNarrow ? 0 : MARGIN) - pad * 2,
        gap: isNarrow ? 30 : 44,
        rowGap: 50,
        bandGap: isNarrow ? 26 : 54,
        bandHead: isNarrow ? 40 : 0,
        mostInRow: 4,
        mostShared: isNarrow ? 0 : 3,
        fillHeight: isNarrow ? 0 : room.h - pad * 2,
        mostBreath: 48,
        ...(isNarrow ? {} : { bandNames: [...sizes('part').values()].map(({ h }) => h) }),
      } satisfies LayoutOptions,
    };
    const layout = layoutMap(laidOut.ideas, laidOut.links, laidOut.options);
    setLaid({ map, parts, ...laidOut, layout, words: saysSizes, width: room.w, isNarrow });
  }, [map, parts, room, fonts, measured]);
  return laid;
}
