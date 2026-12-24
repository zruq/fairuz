// @vitest-environment jsdom
import { type KeyShell, type MousePress, PAGE_MESSAGE_MARK } from '@fairuz/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  PageListener,
  guardFocus,
  isFrom,
  MOST_MESSAGES_A_SECOND,
  MOST_READING_MS,
  watchHeartbeat,
} from './frame-guard';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

describe('PageListener', () => {
  const tried = { mark: PAGE_MESSAGE_MARK, kind: 'tried', text: ' Guessed 14 ' };

  it('hears what a page may tell, and passes over the rest', () => {
    const listener = new PageListener();
    expect(
      listener.hear(
        () => tried,
        () => 0,
      ),
    ).toEqual({
      kind: 'message',
      message: { kind: 'tried', text: 'Guessed 14' },
    });
    const others = [
      null,
      'text',
      { kind: 'tried', text: 'no mark' },
      { ...tried, kind: 'open', url: 'https://example.com' },
      { ...tried, text: 'x'.repeat(5000) },
    ];
    for (const data of others)
      expect(
        listener.hear(
          () => data,
          () => 0,
        ),
      ).toEqual({ kind: 'other' });
  });

  it('notices a page that sends without end, whatever it sends', () => {
    const listener = new PageListener();
    for (let i = 0; i < MOST_MESSAGES_A_SECOND; i++)
      listener.hear(
        () => (i % 2 ? tried : null),
        () => 500,
      );
    expect(
      listener.hear(
        () => null,
        () => 500,
      ),
    ).toEqual({ kind: 'flood' });
    // A lively one is fine: it is counted by the second.
    const lively = new PageListener();
    for (let i = 0; i < 600; i++) {
      expect(
        lively.hear(
          () => tried,
          () => i * (1000 / 60),
        ).kind,
      ).toBe('message');
    }
  });
});

describe('PageListener, with messages that take long to read', () => {
  /** Sends one every so often, each of which takes this long to read. */
  const send = (every: number, takes: number, times: number) => {
    const listener = new PageListener();
    let now = 0;
    const kinds = Array.from({ length: times }, (_, i) => {
      now = Math.max(now, i * every);
      const read = () => {
        now += takes;
        return null;
      };
      return listener.hear(read, () => now).kind;
    });
    return kinds.indexOf('flood');
  };

  it('notices few that hold the window up, and one that does so by itself', () => {
    expect(send(250, 150, 20)).toBeGreaterThan(0);
    expect(send(1000, MOST_READING_MS + 1, 3)).toBe(0);
  });

  it('lets a page save all it may, again and again', () => {
    expect(send(100, 6, 600)).toBe(-1);
  });
});

describe('isFrom', () => {
  const page = { parent: window } as unknown as Window;
  const from = (source: unknown, origin = 'null') =>
    isFrom({ source, origin } as MessageEvent, page);

  it('knows the page and every frame inside it, and no other', () => {
    const inner = { parent: page };
    expect(from(page)).toBe(true);
    expect(from({ parent: inner })).toBe(true);
    expect(from({ parent: window })).toBe(false);
    expect(from(window, 'fairuz://app')).toBe(false);
    // Not a frame: a worker, or a port.
    expect(from({})).toBe(false);
  });

  it('counts one whose frame is gone when it can only have been in a page', () => {
    expect(from(null)).toBe(true);
    expect(from(null, 'fairuz://app')).toBe(false);
  });
});

describe('watchHeartbeat', () => {
  it('gives up on a page that stops answering, not on one that answers', () => {
    const onSilent = vi.fn();
    const heart = watchHeartbeat({ ping: () => heart.alive(), onSilent });
    vi.advanceTimersByTime(60_000);
    expect(onSilent).not.toHaveBeenCalled();
    heart.stop();

    const silent = watchHeartbeat({ ping: () => undefined, onSilent });
    vi.advanceTimersByTime(9_000);
    expect(onSilent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6_000);
    expect(onSilent).toHaveBeenCalled();
    silent.stop();
  });

  it('does not take the sleep of the computer for silence', () => {
    const onSilent = vi.fn();
    const heart = watchHeartbeat({ ping: () => heart.alive(), onSilent });
    vi.advanceTimersByTime(5_000);
    vi.setSystemTime(Date.now() + 8 * 60 * 60_000);
    vi.advanceTimersByTime(5_000);
    expect(onSilent).not.toHaveBeenCalled();
    heart.stop();
  });
});

describe('watchHeartbeat, in a window nobody sees', () => {
  it('expects no answer', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const onSilent = vi.fn();
    const heart = watchHeartbeat({ ping: () => undefined, onSilent });
    vi.advanceTimersByTime(120_000);
    expect(onSilent).not.toHaveBeenCalled();
    heart.stop();
    vi.restoreAllMocks();
  });
});

describe('guardFocus', () => {
  let chat: HTMLTextAreaElement;
  let around: HTMLElement;
  let frame: HTMLIFrameElement;
  let refuse: (pageId?: string) => void;
  /** The shell tells of a press or of letting go, by the corner of what got it. */
  let tellPress: (press: MousePress) => void;
  let shortcut: (pageId: string) => void;
  let left: () => void;
  let release: () => void;
  const setIn = vi.fn();
  const told = { onEnter: vi.fn(), onThief: vi.fn() };
  const none = () => undefined;
  const shell: KeyShell = {
    setIn,
    onRefused: (listener) => ((refuse = (pageId = 'page_1') => listener(pageId)), none),
    onLeft: (listener) => ((left = listener), none),
    onPressed: (listener) => ((tellPress = listener), none),
    onShortcut: (listener) => (
      (shortcut = (pageId) =>
        listener(pageId, {
          key: 'w',
          code: 'KeyW',
          ctrlKey: true,
          metaKey: false,
          shiftKey: false,
        })),
      none
    ),
  };

  function start(hasTouch = false) {
    document.body.innerHTML = '<textarea></textarea><div><iframe></iframe></div>';
    chat = document.querySelector('textarea')!;
    around = document.querySelector('div')!;
    frame = document.querySelector('iframe')!;
    put(frame, 40, 60);
    chat.focus();
    release = guardFocus('page_1', frame, around, told, { shell, hasTouch });
  }
  beforeEach(() => {
    vi.spyOn(window, 'focus').mockImplementation(none);
    vi.clearAllMocks();
    start();
  });
  afterEach(() => {
    release();
    vi.restoreAllMocks();
  });

  /** jsdom has no layout, so each frame is put somewhere. */
  const put = (element: HTMLIFrameElement, left: number, top: number) => {
    const at = { left, top, width: 300, height: 200 } as DOMRect;
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(at);
    return element;
  };
  const frameAt = (left: number, top: number) => {
    const other = document.createElement('iframe');
    document.body.append(other);
    return put(other, left, top);
  };
  /** The corner of the window, and of a list that is open over whatever there is. */
  const WINDOW = { left: 0, top: 0 };
  const LIST = { left: 133, top: 77 };
  type Place = typeof WINDOW | HTMLIFrameElement;
  const pressIn = (place: Place = frame, isRelease = false): MousePress => {
    const at = place instanceof HTMLIFrameElement ? place.getBoundingClientRect() : place;
    // The window hears of its own at 10, 10.
    const within = place instanceof HTMLIFrameElement || place === LIST ? 25 : 10;
    return { left: at.left, top: at.top, x: within, y: within, isRelease };
  };
  const press = (place?: Place) => tellPress(pressIn(place));
  const letGo = (place?: Place) => tellPress(pressIn(place, true));

  /** What the browser does when the focus goes into a frame. */
  const intoFrame = () => {
    frame.focus();
    window.dispatchEvent(new Event('blur'));
  };
  const settle = () => vi.advanceTimersByTime(100);
  const pressOn = (target: Element, pointerType = 'mouse') =>
    target.dispatchEvent(
      Object.assign(new Event('pointerdown', { bubbles: true }), {
        pointerType,
        clientX: 10,
        clientY: 10,
      }),
    );

  it('hands the focus back to where they were writing', () => {
    intoFrame();
    settle();
    expect(document.activeElement).toBe(chat);
    expect(setIn).not.toHaveBeenCalledWith('page_1');
    expect(told.onEnter).not.toHaveBeenCalled();
  });

  it('lets them in with a press that only the shell saw, and out again', () => {
    press();
    intoFrame();
    settle();
    expect(document.activeElement).toBe(frame);
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    expect(told.onEnter).toHaveBeenCalledTimes(1);
    chat.focus();
    expect(setIn).toHaveBeenLastCalledWith(null);
  });

  it('is not fooled by a page that takes the focus when they press in the window', () => {
    press(WINDOW);
    pressOn(chat);
    intoFrame();
    settle();
    expect(document.activeElement).toBe(chat);
    expect(setIn).not.toHaveBeenCalledWith('page_1');
  });

  it('lets them in with a press on the frame, which the window gets while the page is new', () => {
    document.elementFromPoint = () => frame;
    pressOn(frame);
    press(WINDOW);
    intoFrame();
    settle();
    expect(document.activeElement).toBe(frame);
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('leaves a press in another page, and what that one is refused, to that one', () => {
    press(frameAt(400, 60));
    settle();
    refuse('page_2');
    settle();
    expect(setIn).not.toHaveBeenCalledWith('page_1');
    expect(document.activeElement).toBe(chat);
    expect(told.onThief).not.toHaveBeenCalled();
  });

  const enter = () => {
    press();
    intoFrame();
    settle();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
  };

  it('leaves them in it when they pick from a list, whatever that lies over', () => {
    enter();
    press(LIST);
    settle();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    expect(document.activeElement).toBe(frame);
  });

  it('has them leave with a press in the window that only closes a list of the page', () => {
    enter();
    const other = document.body.appendChild(document.createElement('input'));
    document.elementFromPoint = () => other;
    // The list gets the press, and the window hears of nothing.
    press(LIST);
    letGo(WINDOW);
    expect(setIn).toHaveBeenLastCalledWith(null);
    // At once, and to where they pressed: they may write on without a pause.
    expect(document.activeElement).toBe(other);
    letGo(WINDOW);
    expect(told.onThief).not.toHaveBeenCalled();
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('goes by where they press, and not by where they let go after dragging', () => {
    // Text of the chat is selected, past its edge and onto the page.
    pressOn(chat);
    press(WINDOW);
    letGo();
    settle();
    expect(setIn).not.toHaveBeenCalledWith('page_1');
    // And something in the page is dragged past the edge of that.
    enter();
    for (const place of [WINDOW, frameAt(400, 60)]) {
      press();
      letGo(place);
      settle();
      expect(setIn).toHaveBeenLastCalledWith('page_1');
      expect(document.activeElement).toBe(frame);
    }
  });

  it('gives them back to where they write when a busy page has not closed its list yet', () => {
    enter();
    document.elementFromPoint = () => chat;
    press(LIST);
    letGo(LIST);
    expect(setIn).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(chat);
    // Over anything else, it is an entry that they pick.
    enter();
    document.elementFromPoint = () => document.body;
    press(LIST);
    letGo(LIST);
    settle();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('goes by the later of two presses, also when it hears of the older one last', () => {
    // The window was busy: it handles what it hears itself before what the shell has sent.
    pressOn(chat);
    chat.focus();
    press();
    press(WINDOW);
    settle();
    expect(setIn).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(chat);
  });

  it('takes no list for the page that has put it on its own corner', () => {
    enter();
    document.elementFromPoint = () => chat;
    // Closed with a press far beside the frame, which the list gets all the same.
    tellPress({ ...pressIn(), x: 700, y: 400 });
    letGo(WINDOW);
    expect(setIn).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(chat);
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('leaves the focus alone that a press brings into a frame inside the page', () => {
    const focus = vi.spyOn(frame, 'focus');
    press();
    expect(focus).not.toHaveBeenCalled();
    intoFrame();
    focus.mockClear();
    settle();
    expect(focus).not.toHaveBeenCalled();
    // It is only given when the press brought none.
    pressOn(chat);
    chat.focus();
    press();
    settle();
    expect(document.activeElement).toBe(frame);
  });

  it('gives a frame of something else its focus back, also when they came from the window', () => {
    const other = frameAt(400, 60);
    press(other);
    other.focus();
    intoFrame();
    settle();
    expect(document.activeElement).toBe(other);
  });

  it('knows the places also where the shell counts from somewhere else', () => {
    // A press that both hear of says from where.
    pressOn(chat);
    press({ left: 16, top: 38 });
    tellPress({ ...pressIn(), left: 56, top: 98 });
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    pressOn(chat);
    press(WINDOW);
    expect(setIn).toHaveBeenLastCalledWith(null);
    press();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
  });

  it('is entered also before the places are known, when the focus went there', () => {
    const isHovered = vi.spyOn(frame, 'matches').mockReturnValue(true);
    tellPress({ ...pressIn(), left: 999, top: 999 });
    intoFrame();
    settle();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    isHovered.mockRestore();
  });

  it('has them leave when a key goes to a frame of something else', () => {
    press();
    intoFrame();
    settle();
    const other = document.createElement('iframe');
    document.body.append(other);
    other.focus();
    left();
    expect(setIn).toHaveBeenLastCalledWith(null);
    intoFrame();
    settle();
    expect(document.activeElement).toBe(other);
  });

  it('has them leave when they press in a frame of something else, such as a plugin', () => {
    press();
    intoFrame();
    settle();
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    const other = frameAt(400, 60);
    other.focus();
    press(other);
    expect(setIn).toHaveBeenLastCalledWith(null);
    // However soon the page takes the focus back: where they pressed is what counts.
    intoFrame();
    settle();
    expect(setIn).toHaveBeenLastCalledWith(null);
    expect(document.activeElement).toBe(other);
    // And when the page takes the focus from there, it goes back there.
    intoFrame();
    settle();
    expect(document.activeElement).toBe(other);
  });

  it('closes one that takes it now and then, since each time costs a letter', () => {
    for (let i = 0; i < 3; i++) {
      expect(told.onThief).not.toHaveBeenCalled();
      intoFrame();
      settle();
      vi.advanceTimersByTime(10_000);
    }
    expect(told.onThief).toHaveBeenCalled();
  });

  it('gives the window its shortcuts, pressed in this page', () => {
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    shortcut('page_2');
    expect(heard).not.toHaveBeenCalled();
    shortcut('page_1');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0]?.[0]).toMatchObject({ key: 'w', ctrlKey: true });
    window.removeEventListener('keydown', heard);
  });

  describe('Tab', () => {
    /** No test can press a real key, and only that counts. So this calls what listens to it. */
    const pressTab = (how: Partial<KeyboardEvent> = {}) => {
      const listen = vi.spyOn(window, 'addEventListener');
      release();
      start();
      const [, onKeyDown] = listen.mock.calls.findLast(([type]) => type === 'keydown')!;
      const isPlain = { ctrlKey: false, metaKey: false, altKey: false };
      const event = { key: 'Tab', isTrusted: true, defaultPrevented: false, ...isPlain, ...how };
      (onKeyDown as (event: unknown) => void)(event);
    };

    it('lets them in when it leads to the page', () => {
      pressTab();
      intoFrame();
      expect(setIn).toHaveBeenLastCalledWith('page_1');
      settle();
      expect(document.activeElement).toBe(frame);
    });

    it.each([
      ['a note used it', { defaultPrevented: true }],
      ['it was Ctrl+Tab', { ctrlKey: true }],
      ['the shell passed it on from a page', { isTrusted: false, ctrlKey: true }],
      ['a page made it up', { isTrusted: false }],
    ])('does not when %s and the page takes the focus', (_why, how) => {
      pressTab(how);
      intoFrame();
      settle();
      expect(setIn).not.toHaveBeenCalledWith('page_1');
      expect(document.activeElement).toBe(chat);
    });

    it('does not when it led somewhere else, or was a while ago', () => {
      const other = document.createElement('button');
      pressTab();
      document.body.append(other);
      other.focus();
      intoFrame();
      settle();
      expect(document.activeElement).toBe(other);
      pressTab();
      vi.advanceTimersByTime(150);
      intoFrame();
      settle();
      expect(setIn).not.toHaveBeenCalledWith('page_1');
    });
  });

  it('says when it starts that they are in none, since the window may have loaded again', () => {
    expect(setIn.mock.calls).toEqual([[null]]);
  });

  describe('two apps', () => {
    let other: HTMLIFrameElement;
    let releaseOther: () => void;
    let refuseOther: (pageId: string) => void;
    let tellOther: (press: MousePress) => void;
    const pressBoth = (place: Place) => {
      tellPress(pressIn(place));
      tellOther(pressIn(place));
    };
    const toldOther = { onEnter: vi.fn(), onThief: vi.fn() };
    beforeEach(() => {
      const place = document.createElement('div');
      other = document.createElement('iframe');
      place.append(put(other, 400, 60));
      document.body.append(place);
      const its: KeyShell = {
        ...shell,
        onRefused: (listener) => ((refuseOther = listener), none),
        onPressed: (listener) => ((tellOther = listener), none),
      };
      releaseOther = guardFocus('page_2', other, place, toldOther, { shell: its });
    });
    afterEach(() => releaseOther());
    const enter = (app: HTMLIFrameElement) => {
      pressBoth(app);
      app.focus();
      settle();
    };

    it('lets them go from one to the other and back', () => {
      for (const [app, pageId] of [
        [frame, 'page_1'],
        [other, 'page_2'],
        [frame, 'page_1'],
        [other, 'page_2'],
      ] as const) {
        enter(app);
        expect(setIn).toHaveBeenLastCalledWith(pageId);
        expect(document.activeElement).toBe(app);
      }
      expect(told.onThief).not.toHaveBeenCalled();
      expect(toldOther.onThief).not.toHaveBeenCalled();
      chat.focus();
      expect(setIn).toHaveBeenLastCalledWith(null);
    });

    it('leaves them in the one whose list lies over the other', () => {
      enter(frame);
      vi.spyOn(other, 'matches').mockReturnValue(true);
      pressBoth(LIST);
      settle();
      expect(setIn).toHaveBeenLastCalledWith('page_1');
      expect(document.activeElement).toBe(frame);
    });

    it('takes them to the one they press in, however slow it is and whatever the first does', () => {
      enter(frame);
      // The focus stays in the first: the second is slow, or the first took it back at once.
      pressBoth(other);
      expect(setIn).toHaveBeenLastCalledWith('page_2');
      frame.focus();
      refuse('page_1');
      settle();
      expect(setIn).toHaveBeenLastCalledWith('page_2');
      expect(document.activeElement).toBe(other);
      expect(toldOther.onThief).not.toHaveBeenCalled();
    });

    it('gives the focus to neither when they went from both to the window', () => {
      enter(other);
      enter(frame);
      // They close a list of the page with a press on nothing in particular.
      pressBoth(LIST);
      tellPress(pressIn(WINDOW, true));
      tellOther(pressIn(WINDOW, true));
      expect(setIn).toHaveBeenLastCalledWith(null);
      const [here, there] = [vi.spyOn(frame, 'focus'), vi.spyOn(other, 'focus')];
      // And each of them takes the focus once.
      refuse('page_1');
      refuseOther('page_2');
      settle();
      expect(here).not.toHaveBeenCalled();
      expect(there).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(chat);
    });

    it('gives the keys back to the one they are in when the other takes them', () => {
      enter(frame);
      other.focus();
      refuse('page_2');
      refuseOther('page_2');
      settle();
      expect(document.activeElement).toBe(frame);
      expect(setIn).toHaveBeenLastCalledWith('page_1');
    });

    it('gives it back also to one that still counts as focused, which would get no key', () => {
      enter(frame);
      const blur = vi.spyOn(frame, 'blur');
      refuseOther('page_2');
      settle();
      expect(blur).toHaveBeenCalled();
      expect(document.activeElement).toBe(frame);
    });

    it('leaves what the other is refused to the other', () => {
      frame.focus();
      refuse('page_2');
      settle();
      expect(document.activeElement).toBe(frame);
    });
  });

  it('closes a page that goes on taking it, and counts one time once', () => {
    intoFrame();
    refuse();
    refuse();
    settle();
    expect(told.onThief).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(500);
      refuse();
      settle();
    }
    expect(told.onThief).toHaveBeenCalled();
  });

  it('has a tap go through a cover, where only the page would hear of it', () => {
    release();
    start(true);
    const cover = around.lastElementChild as HTMLElement;
    expect(cover.hidden).toBe(false);
    pressOn(cover, 'touch');
    expect(cover.hidden).toBe(true);
    expect(setIn).toHaveBeenLastCalledWith('page_1');
    // Back again when they go on elsewhere.
    pressOn(chat, 'touch');
    expect(cover.hidden).toBe(false);
    release();
    expect(cover.isConnected).toBe(false);
  });

  it('has no cover where there is no touch, or under a mouse', () => {
    expect(around.children).toHaveLength(1);
    release();
    start(true);
    const cover = around.lastElementChild as HTMLElement;
    cover.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
    expect(cover.hidden).toBe(true);
    around.dispatchEvent(new Event('pointerleave'));
    expect(cover.hidden).toBe(false);
  });

  it('leaves no app with the keys when it goes', () => {
    press();
    intoFrame();
    settle();
    release();
    expect(setIn).toHaveBeenLastCalledWith(null);
  });
});
