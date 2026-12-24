import {
  INTERACTIVE_PATH,
  type KeyShell,
  lookQuery,
  PAGE_MESSAGE_MARK,
  type PageLook,
} from '@fairuz/contracts';
import { useWords } from 'fairuz';
import { shell } from 'fairuz/app';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { guardFocus, isFrom, PageListener, watchHeartbeat } from './frame-guard';
import * as words from './words';

const GATHER_MS = 300;

/** It no longer answers, sends without end, keeps taking the keyboard, or went elsewhere. */
export type StopReason = 'silent' | 'flood' | 'keyboard' | 'left';

interface PageFrameProps {
  title: string;
  /** Where the server has the page. */
  address: string;
  look: PageLook;
  /** At once each time, and maybe with every frame it draws. */
  onSave: (saved: string | null) => void;
  onTried: (text: string) => void;
  /** They came to its end. What was tried was told just before. */
  onDone: () => void;
  onProblem: (text: string) => void;
  onEnter: () => void;
  /** Its tab went to another place, so the browser has loaded it again, with what it knew at first. */
  onMoved: () => void;
  /** It hangs, was ended because it used too much, or got in the way. The frame has to go. */
  onStopped: (why: StopReason) => void;
}

/**
 * The frame of an activity. A model wrote it, maybe after reading a file made to mislead it,
 * so the frame has no origin (`sandbox` without `allow-same-origin`, never to be added) and the page
 * can load and send nothing. What is left to it are a few kinds of messages, read here. Forms are
 * allowed only because the page would not hear of a submitted one otherwise; none can go anywhere.
 */
export function PageFrame({
  title,
  address,
  look,
  onSave,
  onTried,
  onDone,
  onProblem,
  onEnter,
  onMoved,
  onStopped,
}: PageFrameProps) {
  const { say } = useWords();
  const frame = useRef<HTMLIFrameElement | null>(null);
  const around = useRef<HTMLDivElement | null>(null);
  // Written into the address once: later changes are sent, so that the page keeps what is in it.
  const [src] = useState(() => `${address}?${lookQuery(look)}`);

  /** What the shell knows it by, which it takes from the address. */
  const [pageId = ''] = new URL(address).pathname.slice(INTERACTIVE_PATH.length).split('/');

  const save = useEffectEvent(onSave);
  const tell = useEffectEvent((heard: 'tried' | 'problem', text: string) =>
    heard === 'tried' ? onTried(text) : onProblem(text),
  );
  const done = useEffectEvent(onDone);
  const enter = useEffectEvent(onEnter);
  const moved = useEffectEvent(onMoved);
  const stopped = useEffectEvent(onStopped);

  useEffect(() => {
    const element = frame.current!;
    const place = around.current!;
    /**
     * Stays the same wherever the page goes, and is another one once the frame is put somewhere else.
     * What is in there then is out of date, so nothing it says counts.
     */
    const page = element.contentWindow;
    const listener = new PageListener();
    let isOver = false;
    const stop = (why: StopReason) => {
      if (isOver) return;
      isOver = true;
      // At once: a page in a loop goes on sending until its frame is gone, and what it has sent by
      // then still comes.
      window.removeEventListener('message', onMessage);
      element.remove();
      stopped(why);
    };
    const heartbeat = watchHeartbeat({
      ping: () => page?.postMessage({ mark: PAGE_MESSAGE_MARK, kind: 'ping' }, '*'),
      onSilent: () => stop('silent'),
    });

    // Gathered, however fast they come: each of them changes what is on screen.
    let tried: string | null = null;
    let lastTold: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      timer = undefined;
      if (tried !== null) {
        lastTold = tried;
        tell('tried', tried);
      }
      tried = null;
    };

    function onMessage(event: MessageEvent<unknown>) {
      if (isOver || !isFrom(event, page)) return;
      const heard = listener.hear(() => event.data);
      if (heard.kind === 'flood') return stop('flood');
      // What it puts into itself counts, but only the page is listened to.
      if (event.source !== page) return;
      heartbeat.alive();
      if (heard.kind === 'other') return;
      const { message } = heard;
      if (message.kind === 'problem') tell('problem', message.text);
      if (message.kind === 'save') save(message.saved);
      if (message.kind === 'tried') {
        tried = message.text;
        timer ??= setTimeout(flush, GATHER_MS);
      }
      if (message.kind === 'done') {
        // A page may say it each time it draws, and the same result once more is no news.
        const how = message.text || tried;
        tried = how === lastTold ? null : how;
        flush();
        done();
      }
    }
    window.addEventListener('message', onMessage);
    // Once for its own page. After that something else is in the frame, such as the notice that an
    // address is closed to it.
    let isLoaded = false;
    const onLoad = () => {
      if (isOver) return;
      if (element.contentWindow !== page) {
        isOver = true;
        moved();
      } else if (isLoaded) stop('left');
      isLoaded = true;
    };
    element.addEventListener('load', onLoad);
    const release = guardFocus(
      pageId,
      element,
      place,
      {
        onEnter: () => enter(),
        onThief: () => stop('keyboard'),
      },
      {
        shell: shell?.interactive as KeyShell | undefined,
        hasTouch: navigator.maxTouchPoints > 0,
      },
    );
    return () => {
      isOver = true;
      window.removeEventListener('message', onMessage);
      element.removeEventListener('load', onLoad);
      heartbeat.stop();
      release();
      flush();
    };
  }, [pageId]);

  const { dark, lang, dir } = look;
  useEffect(() => {
    frame.current?.contentWindow?.postMessage(
      { mark: PAGE_MESSAGE_MARK, kind: 'look', dark, lang, dir },
      '*',
    );
  }, [dark, lang, dir]);

  return (
    <div ref={around} className="relative min-h-0 flex-1">
      <iframe
        ref={frame}
        // Not a `title`: it would show over the page under a resting pointer.
        aria-label={say(words.frame, { title })}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        src={src}
        className="block size-full border-0"
        style={{ colorScheme: dark ? 'dark' : 'light' }}
      />
    </div>
  );
}
