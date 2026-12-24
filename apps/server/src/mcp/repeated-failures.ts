import type { ToldCall } from '../providers/types.ts';

/** A model that does the same again after this many failures is told that it won't help. */
const TOLD_AT = 3;
/** And one that still goes on is stopped: a loop uses up the learner's plan. */
const ENDED_AT = 6;
/**
 * It counts once so long went by in which no call ran. Some apps make the calls of one message one
 * after another, and a good reply can have many that fail alike, such as pages past the reading
 * limit: the model gets to read that the first of them failed only when all are through. How long
 * calls take says nothing about that.
 */
const ONE_TRY_MS = 3_000;

interface Moment {
  /** Counted: a clock can stand still between two calls. */
  order: number;
  /** How long no call ran until then, all in all. */
  idleMs: number;
}

interface Failing {
  count: number;
  /** The `order` of the last answer. */
  answered: number;
  /** The `idleMs` when it counted last. */
  countedAt: number;
}

/**
 * Tool calls of one session that keep failing for the same reason. Several that run at once count as
 * one: the model had not seen yet that the first of them failed.
 */
export class RepeatedFailures {
  /** By tool, then by what went wrong. */
  private readonly failures = new Map<string, Map<string, Failing>>();
  private readonly now: () => number;
  private moments = 0;
  private running = 0;
  private idleMs = 0;
  private idleSince: number;
  /** When the app says that a call began, by its own id. */
  private readonly begun = new Map<string, Moment>();
  /** By tool, failures answered here that the app has not told of yet. */
  private readonly untold = new Map<string, number>();

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
    this.idleSince = now();
  }

  private moment(): Moment {
    const idleNow = this.running === 0 ? this.now() - this.idleSince : 0;
    return { order: ++this.moments, idleMs: this.idleMs + idleNow };
  }

  /** When a call comes in, which is over with `worked` or `failed`. */
  begins(): Moment {
    const moment = this.moment();
    this.idleMs = moment.idleMs;
    this.running++;
    return moment;
  }

  private ends(): void {
    this.running--;
    if (this.running === 0) this.idleSince = this.now();
  }

  /** Something else worked with it, so what follows is no loop. */
  worked(toolName: string): void {
    this.ends();
    this.failures.delete(toolName);
  }

  /**
   * A call as the app tells of it. One that does not fit the description of its tool an app can turn
   * down itself, and then it never gets here: OpenCode does. The others that failed it tells of too,
   * once they were answered here. True when that was the last time.
   */
  heard({ callId, failed }: ToldCall): boolean {
    if (!failed) {
      this.begun.set(callId, this.moment());
      return false;
    }
    const { toolName, error } = failed;
    const untold = this.untold.get(toolName) ?? 0;
    if (untold > 0) {
      this.untold.set(toolName, untold - 1);
      return false;
    }
    // It never ran: up to now the model was writing it.
    const now = this.moment();
    return this.count(toolName, error, { ...now, order: (this.begun.get(callId) ?? now).order })
      .isLast;
  }

  /** What the model is told beside the error, and whether that was the last time. */
  failed(toolName: string, error: string, begun: Moment): { advice?: string; isLast: boolean } {
    this.ends();
    this.untold.set(toolName, (this.untold.get(toolName) ?? 0) + 1);
    return this.count(toolName, error, begun);
  }

  private count(
    toolName: string,
    error: string,
    begun: Moment,
  ): { advice?: string; isLast: boolean } {
    const ofTool = this.failures.get(toolName) ?? new Map();
    this.failures.set(toolName, ofTool);
    const before = ofTool.get(error);
    if (before && begun.order <= before.answered) return { isLast: false };
    const isAnother = !before || begun.idleMs - before.countedAt >= ONE_TRY_MS;
    const count = (before?.count ?? 0) + (isAnother ? 1 : 0);
    const countedAt = isAnother ? begun.idleMs : before.countedAt;
    ofTool.set(error, { count, answered: ++this.moments, countedAt });
    if (count < TOLD_AT) return { isLast: false };
    return {
      advice: `${toolName} has failed ${count} times now for the same reason, so do not send it like this again. Change what the error names, or do without it and say in your reply what did not work. If it goes on, your reply is ended here.`,
      isLast: isAnother && count === ENDED_AT,
    };
  }
}
