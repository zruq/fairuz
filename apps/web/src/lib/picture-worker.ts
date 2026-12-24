import type { PictureJob, PictureReply } from './picture.worker.ts';

/** Pictures drawn at once: each takes a core and about 100 MB. */
export const PICTURES_AT_ONCE = Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2));
/** A picture takes a second or two; one that takes this long never ends. */
const TIMEOUT_MS = 60_000;
/** A worker keeps the memory of the biggest photo it read. */
const IDLE_MS = 10_000;

interface Queued {
  job: PictureJob;
  resolve: (images: Blob[]) => void;
  reject: (reason: Error) => void;
}

const queue: Queued[] = [];
/** Thumbnails: only when nothing else is waiting. */
const thumbnails: Queued[] = [];
const resting: Worker[] = [];
let working = 0;
let idle: number | undefined;

function stopResting(): void {
  for (const worker of resting.splice(0)) worker.terminate();
}

function draw(worker: Worker, { job, resolve, reject }: Queued): void {
  const done = (reusable: boolean) => {
    window.clearTimeout(timer);
    worker.onmessage = null;
    worker.onerror = null;
    working -= 1;
    if (reusable) resting.push(worker);
    else worker.terminate();
    startNext();
  };
  const timer = window.setTimeout(() => {
    done(false);
    reject(new Error('Picture took too long'));
  }, TIMEOUT_MS);
  worker.onmessage = ({ data }: MessageEvent<PictureReply>) => {
    done(true);
    if (data) resolve(data);
    else reject(new Error('Picture not read'));
  };
  worker.onerror = () => {
    done(false);
    reject(new Error('Picture worker stopped'));
  };
  worker.postMessage(job);
}

function startNext(): void {
  window.clearTimeout(idle);
  while (working < PICTURES_AT_ONCE) {
    const next = queue.shift() ?? thumbnails.shift();
    if (!next) break;
    working += 1;
    const worker =
      resting.pop() ??
      new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' });
    draw(worker, next);
  }
  if (working === 0) idle = window.setTimeout(stopResting, IDLE_MS);
}

export function runPictureJob(job: PictureJob): Promise<Blob[]> {
  return new Promise<Blob[]>((resolve, reject) => {
    (job.kind === 'thumbnail' ? thumbnails : queue).push({ job, resolve, reject });
    startNext();
  });
}
