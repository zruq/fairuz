import { BEATS } from '../sounds/aria.ts';
import { react } from './marks.ts';
import { type hear as hearType, setPlayer } from './sound.ts';

/**
 * What can be heard on the first page, by whoever switches it on: small sounds of what the page does
 * by itself, and one piece of music. All of it is loaded then, and not before.
 */
const files = import.meta.glob<string>('../sounds/*.mp3', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});
const urlOf = (name: string) => files[`../sounds/${name}.mp3`]!;

interface Sound {
  /** One after another, so that nothing sounds the same twice in a row. */
  takes: string[];
  /** The recordings are all equally loud. */
  gain: number;
  /** Not again for so long, in milliseconds. */
  rests?: number;
  /** Where it is, from -1 on the left to 1 on the right. */
  pan?: number;
}
const SOUNDS = {
  /** A letter is typed. However fast somebody scrolls, nobody types faster than this. */
  key: { takes: ['key-1', 'key-3', 'key-5', 'key-2', 'key-4'], gain: 0.16, rests: 62 },
  /** The pages of a book are turned to another place. */
  page: { takes: ['page-1'], gain: 0.2, rests: 900 },
  /** Going on by one part. */
  leaf: { takes: ['leaf-1', 'leaf-2'], gain: 0.19 },
  /** Something small is put beside what one reads. */
  note: { takes: ['note-1', 'note-2'], gain: 0.24 },
  /** A sheet is laid down. */
  sheet: { takes: ['sheet-1'], gain: 0.22 },
  /** A box is drawn around a figure. */
  pencil: { takes: ['pencil-1'], gain: 0.16 },
  /** The box is closed, and what is in it is a picture now. */
  shutter: { takes: ['shutter-1'], gain: 0.36 },
  /** The cursor of a scene presses something, or somebody does who opens the plan. */
  click: { takes: ['click-1'], gain: 0.55 },
  /** A message is sent: a slip of paper goes over the table. */
  send: { takes: ['send-1'], gain: 0.4 },
  /** Something is ticked off. */
  tick: { takes: ['tick-1', 'tick-2'], gain: 0.34 },
  /** Much of a plan is put in another order. */
  sort: { takes: ['sort-1'], gain: 0.32 },
  /** Something is chosen. The same for a right and a wrong answer. */
  tap: { takes: ['tap-1'], gain: 0.32 },
  /** The logo in a painting says something: two notes of the key the music is in. */
  says: { takes: ['says-1', 'says-2'], gain: 0.3 },
  /** Where the music is soft: somebody else reads on, and others are at home, a room away. */
  quiet: { takes: ['quiet-1', 'quiet-2'], gain: 0.26 },
  dishes: { takes: ['dishes-1', 'dishes-2'], gain: 0.3, pan: 0.55 },
  cough: { takes: ['cough-1', 'cough-2'], gain: 0.26, pan: -0.45 },
} satisfies Record<string, Sound>;
export type SoundName = keyof typeof SOUNDS;

const MUSIC_GAIN = 1.2;
/** Where Fairuz is quiet, the music is only just there. */
const SOFT_GAIN = 0.24;
/** Of the small sounds, how much comes back from the room, so that they are in one with the piano. */
const ECHO = { gain: 0.3, seconds: 1.4 };

/** What goes on under everything in two of the rooms: at home by the fire, and beside the candles. */
const BEDS = {
  quiet: [
    { name: 'room', gain: 0.3, pan: 0 },
    { name: 'fire', gain: 0.6, pan: -0.25 },
    { name: 'kitchen', gain: 0.45, pan: 0.55 },
  ],
  seat: [{ name: 'candle', gain: 0.35, pan: 0 }],
};
type Bedded = keyof typeof BEDS;
/** Each begins and ends with so much of itself, so that no join is heard. In seconds. */
const JOIN = 0.1;

/** In seconds: the music goes, comes back, and begins at its first note. And the beds. */
const FADE = { out: 4, back: 3, first: 0.05, bed: 3 };
/** So long it is still before the music begins again, or its end would run into its first note. */
const PAUSE_MS = 6000;
/** The quiet begins when somebody has been in its room for so long, and not when they rush by. */
const QUIET_MS = 500;
/** What happens at home, each after so many milliseconds, more or less. Then it begins again. */
const HOME: [SoundName, number][] = [
  ['quiet', 1900],
  ['dishes', 3400],
  ['quiet', 4800],
  ['cough', 4200],
  ['quiet', 7000],
  ['dishes', 6000],
  ['quiet', 9000],
];

interface Desk {
  ctx: AudioContext;
  whole: GainNode;
  tune: GainNode;
  things: AudioNode;
  beds: Record<Bedded, GainNode>;
  music: HTMLAudioElement;
  recordings: Map<string, AudioBuffer>;
  /** Each of them, come or not. */
  loads: Promise<void>[];
}
let desk: Desk | null = null;
let isOn = false;
/** Whether it was switched on in the foot. Otherwise the logo there does not wake up for it. */
let isFromFoot = false;
/** The room in the middle of the screen, if something of its own is heard there. */
let room: Bedded | null = null;
/** Whether the music is soft by now. */
let isQuiet = false;

/** Moves a level from wherever it is, also on its way to another, and is as good as there in time. */
function fade({ gain }: GainNode, to: number, seconds: number) {
  gain.setTargetAtTime(to, desk!.ctx.currentTime, seconds / 5);
}

/** What a room gives back: less and less, and the high parts first. */
function echoOf(ctx: AudioContext): AudioBuffer {
  const { sampleRate } = ctx;
  const buffer = new AudioBuffer({
    length: ECHO.seconds * sampleRate,
    numberOfChannels: 2,
    sampleRate,
  });
  for (const side of [0, 1]) {
    const heard = buffer.getChannelData(side);
    let last = 0;
    for (let i = 0; i < heard.length; i++) {
      last += (Math.random() * 2 - 1 - last) * 0.3;
      heard[i] = last * Math.exp((-6.9 * i) / heard.length);
    }
  }
  return buffer;
}

/** Has to run in the click itself: later, a browser would not let it make a sound. */
function setUp(): Desk {
  const ctx = new AudioContext();
  const node = (to: AudioNode, gain = 1) => {
    const made = new GainNode(ctx, { gain });
    made.connect(to);
    return made;
  };
  const whole = node(ctx.destination, 0);
  const tune = node(whole, 0);
  const beds = { quiet: node(whole, 0), seat: node(whole, 0) };
  // They were recorded from very near, so they are a little sharp.
  const things = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 3500, gain: -6 });
  const echo = new ConvolverNode(ctx, { buffer: echoOf(ctx) });
  things.connect(whole);
  things.connect(echo).connect(node(whole, ECHO.gain));
  const music = new Audio(urlOf('aria'));
  ctx.createMediaElementSource(music).connect(tune);

  const recordings = new Map<string, AudioBuffer>();
  const fetched = async (name: string) => {
    const file = await fetch(urlOf(name));
    recordings.set(name, await ctx.decodeAudioData(await file.arrayBuffer()));
  };
  const loads: Promise<void>[] = [];
  const load = (name: string) => {
    const loading = fetched(name);
    loads.push(loading);
    return loading;
  };
  // What does not come is not heard, and nothing else depends on it.
  for (const { takes } of Object.values(SOUNDS))
    for (const take of takes) load(take).catch(() => {});
  for (const where of ['quiet', 'seat'] as const) {
    for (const { name, gain, pan } of BEDS[where]) {
      const begin = () => {
        const buffer = recordings.get(name)!;
        const [loopStart, loopEnd] = [JOIN, buffer.duration - JOIN];
        const bed = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart, loopEnd });
        bed.connect(new StereoPannerNode(ctx, { pan })).connect(node(beds[where], gain));
        bed.start();
      };
      load(name).then(begin, () => {});
    }
  }
  return { ctx, whole, tune, things, beds, music, recordings, loads };
}

/* The music ------------------------------------------------------------------------------------- */

/** When the music stops, or begins again. */
let turns = 0;
/** The browser wants a click first. Not when somebody has paused it, or pulled out headphones. */
let isRefused = false;
function play() {
  const { music, tune } = desk!;
  clearTimeout(turns);
  const seconds = music.currentTime === 0 ? FADE.first : FADE.back;
  isRefused = false;
  music.play().catch(({ name }) => (isRefused = name === 'NotAllowedError'));
  fade(tune, isQuiet ? SOFT_GAIN : MUSIC_GAIN, seconds);
}
function pause(seconds: number) {
  const { music, tune } = desk!;
  fade(tune, 0, seconds);
  clearTimeout(turns);
  turns = window.setTimeout(() => music.pause(), seconds * 1000);
}
/** At its end it goes back to its first note, and waits there. */
function goBack() {
  desk!.music.currentTime = 0;
  // Otherwise it begins when somebody comes back, or switches it on again.
  if (isOn && !document.hidden) turns = window.setTimeout(play, PAUSE_MS);
}

/** At its first beat, and also while it waits to begin again, this is 0. */
function beat(): number | null {
  if (!isOn || !isFromFoot) return null;
  const { ctx, music } = desk!;
  const at = music.currentTime - (ctx.outputLatency || 0);
  const next = BEATS.findIndex((time) => time > at);
  if (next === 0) return 0;
  if (next < 0) return BEATS.length - 1;
  const [from, to] = [BEATS[next - 1]!, BEATS[next]!];
  return next - 1 + (at - from) / (to - from);
}

/* The rooms ------------------------------------------------------------------------------------- */

let enters = 0;
let happens = 0;
/** The place in `HOME` of what happens next. */
let next = 0;
/** Somebody has come to another room, or switched the sound on in this one. */
function settle() {
  clearTimeout(enters);
  if (!isOn) return;
  for (const where of ['quiet', 'seat'] as const) {
    fade(desk!.beds[where], room === where ? 1 : 0, FADE.bed);
  }
  if ((room === 'quiet') === isQuiet) return;
  enters = window.setTimeout(
    () => {
      isQuiet = !isQuiet;
      fade(desk!.tune, isQuiet ? SOFT_GAIN : MUSIC_GAIN, isQuiet ? FADE.out : FADE.back);
      clearTimeout(happens);
      if (isQuiet) goOnAtHome();
    },
    isQuiet ? 0 : QUIET_MS,
  );
}
function goOnAtHome() {
  const [name, wait] = HOME[next]!;
  happens = window.setTimeout(
    () => {
      hear(name);
      next = (next + 1) % HOME.length;
      goOnAtHome();
    },
    wait * (0.85 + Math.random() * 0.3),
  );
}
function watchRooms() {
  const inMiddle = new Set<Element>();
  const rooms = (['quiet', 'seat'] as const).map(
    (name) => [name, document.querySelector(`.room.${name}`)!] as const,
  );
  const watcher = new IntersectionObserver(
    (entries) => {
      // Measured again here, it could be half a pixel off, and nothing would tell later.
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting) inMiddle.add(target);
        else inMiddle.delete(target);
      }
      room = rooms.find(([, el]) => inMiddle.has(el))?.[0] ?? null;
      settle();
    },
    { rootMargin: '-50% 0px -50% 0px' },
  );
  for (const [, el] of rooms) watcher.observe(el);
}

/* The small sounds ------------------------------------------------------------------------------ */

const heard = new Map<SoundName, { at: number; count: number }>();
/** What sounds now, or will in a moment. */
const sounding = new Set<AudioBufferSourceNode>();

const hear: typeof hearType = (name, { after = 0, from } = {}) => {
  // What a browser does not let sound yet would wait, and all of it come at once.
  if (!isOn || document.hidden || desk!.ctx.state !== 'running') return;
  const { top, bottom } = from?.getBoundingClientRect() ?? { top: 0, bottom: 1 };
  if (bottom <= 0 || top >= innerHeight) return;
  const { ctx, things, recordings } = desk!;
  const { takes, gain, rests = 0, pan = 0 }: Sound = SOUNDS[name];
  const { at, count } = heard.get(name) ?? { at: -1e5, count: 0 };
  const now = performance.now();
  const there = takes.filter((take) => recordings.has(take));
  if (there.length === 0 || now - at < rests) return;
  const buffer = recordings.get(there[count % there.length]!)!;
  heard.set(name, { at: now, count: count + 1 });
  // Nobody does a thing twice in the same way.
  const by = (share: number) => 1 + (Math.random() * 2 - 1) * share;
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: by(0.03) });
  source
    .connect(new GainNode(ctx, { gain: gain * by(0.15) }))
    .connect(new StereoPannerNode(ctx, { pan }))
    .connect(things);
  source.start(ctx.currentTime + after);
  sounding.add(source);
  source.onended = () => sounding.delete(source);
};

/* The switch ------------------------------------------------------------------------------------ */

const SWITCH_S = 0.35;
let sleeps = 0;

function wake() {
  const { ctx, whole } = desk!;
  clearTimeout(sleeps);
  clearTimeout(happens);
  void ctx.resume();
  fade(whole, 1, SWITCH_S);
  play();
  if (isQuiet) goOnAtHome();
  settle();
}
function rest() {
  const { ctx, whole } = desk!;
  clearTimeout(enters);
  clearTimeout(happens);
  fade(whole, 0, SWITCH_S);
  pause(SWITCH_S);
  sleeps = window.setTimeout(
    () => {
      // Or the rest of it would be heard when the sound comes back.
      for (const source of sounding) source.stop();
      void ctx.suspend();
    },
    SWITCH_S * 1000 + 50,
  );
}

/** Nothing of it could be loaded, so there is nothing to switch on. */
let isLost = false;

function begin() {
  desk = setUp();
  const { ctx, music, recordings, loads } = desk;
  const noMusic = new Promise<void>((resolve) => {
    // Safari plays only what it can ask for in pieces, and our host sends files whole. Then it is
    // loaded first, and played from there.
    const loadWhole = async () => {
      const file = await fetch(urlOf('aria'))
        .then((answer) => (answer.ok ? answer.blob() : null))
        .catch(() => null);
      if (!file) return resolve();
      music.addEventListener('error', () => resolve(), { once: true });
      music.src = URL.createObjectURL(file);
      if (isOn && !document.hidden) play();
    };
    // Music that has played and breaks off stays silent, instead of starting again.
    music.addEventListener('error', () => void (music.currentTime ? resolve() : loadWhole()), {
      once: true,
    });
  });
  music.addEventListener('ended', goBack);
  void Promise.all([noMusic, Promise.allSettled(loads)]).then(() => {
    if (recordings.size > 0) return;
    if (isOn) toggle();
    isLost = true;
  });
  setPlayer(hear, beat);
  watchRooms();
  // Nobody wants to look for the page that makes a sound.
  document.addEventListener('visibilitychange', () => {
    if (!isOn) return;
    if (document.hidden) rest();
    else wake();
  });
  // When this file came too late for the click, a browser may want another one.
  document.addEventListener('click', () => {
    if (isOn && (ctx.state !== 'running' || isRefused)) wake();
  });
}

/** Switches all of it on or off. Has to be called from a click on one of the switches: `by`. */
export function toggle(by?: Element): void {
  if (isLost) return;
  if (!desk) begin();
  isOn = !isOn;
  isFromFoot = !!by?.closest('.last');
  for (const each of document.querySelectorAll('.sound')) each.ariaPressed = String(isOn);
  if (!isOn) return rest();
  if (!document.hidden) wake();
  // The logo puts on its headphones too.
  const mark = document.querySelector<HTMLElement>('.logo .logo-mark');
  if (mark && !matchMedia('(prefers-reduced-motion: reduce)').matches) void react(mark, 'humming');
}
