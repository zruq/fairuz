import type { Artifact, AssessmentPayload } from './artifacts.ts';
import type { ThreadMessage } from './domain.ts';
import { recipesGot } from './recipes.ts';

/**
 * Something that is made with the learner over several replies, such as a study plan: with
 * questions first, maybe a quiz on the way, and days in between. Where a chat is with it is read from
 * its messages: nothing about it is stored, so it survives a reload and an edited message, and does not
 * depend on the tutor keeping track.
 */
export interface Making {
  /** The study aid whose recipe it goes by. */
  skillId: string;
  /** What it is, in a few words for the tutor: “study plan”. */
  called: string;
  /** What it is made with. */
  tool: string;
  /** Those that make or change what comes of it. With one of them it is there. */
  tools: readonly string[];
  /** For the tutor, with every message until then: what comes next. */
  meanwhile: string;
  /** For the tutor, once a quiz that was made on the way is finished: what that decides. */
  quizIsIn: string;
}

export interface MakingInChat {
  making: Making;
  /** They picked the study aid or the tutor got its recipe, and there is not only a quiz for it. */
  isAskedFor: boolean;
  isMade: boolean;
  /** The last starting quiz that was made for it, until it is used up. */
  quizId: string | null;
  /** When the learner asked for it: a lost reply that was to answer that can have made something. */
  since: string;
}

/**
 * What a quiz is the start of: taken before that is made, to see where it should begin. It says
 * so with the study aid it is for, which makes something over several replies: `find` knows those. Only
 * a quiz that shows what they know can be a start.
 */
export const startOf = <T>(
  { payload, skillId }: { payload: Pick<AssessmentPayload, 'mode'>; skillId: string | null },
  find: (skillId: string) => T | null | undefined,
): T | null => (payload.mode === 'diagnostic' && skillId ? (find(skillId) ?? null) : null);

type ChatMessage = Pick<ThreadMessage, 'role' | 'steps' | 'skillId' | 'createdAt' | 'artifactIds'>;

/** A reply that made it, or changed one that was there. */
export const savedWith = (
  { tools }: Pick<Making, 'tools'>,
  { steps }: Pick<ThreadMessage, 'steps'>,
): boolean =>
  steps.some(
    ({ toolName, isError, target }) =>
      // They can also only read, or answer that nothing came of it, and then nothing is named.
      !isError && Boolean(target) && tools.includes(toolName),
  );

/**
 * What a chat makes with the learner or has made, the one begun last at the end:
 *
 * 1. Each study aid has one place. It begins when they pick the aid, when the tutor gets its recipe, or
 *    when the tutor makes a starting quiz for it.
 * 2. It is made once a reply saves something with the tools of the aid. Where one did before the place
 *    began, it begins as made, since the recipe can be about changing that. Only picking the aid again
 *    starts over.
 * 3. A place has the last starting quiz made for its aid, whatever came first, until that is used up: a
 *    reply after the quiz has made something of the aid, and the aid is picked again.
 */
export function makingsIn(
  messages: readonly ChatMessage[],
  {
    makingOf,
    starting = () => null,
  }: {
    makingOf: (skillId: string) => Making | null;
    /** A saved artifact as a starting quiz. Null for the others. */
    starting?: (artifactId: string) => Pick<Artifact, 'skillId'> | null;
  },
): MakingInChat[] {
  const all = new Map<string, MakingInChat & { isQuizUsed: boolean }>();
  let since = '';
  /** The place of an aid, which begins here when there is none. Null for an aid that needs none. */
  const placeOf = (skillId: string, at: number) => {
    const making = all.has(skillId) ? null : makingOf(skillId);
    if (making) {
      // Also in this very reply, such as one that changes a plan and makes a quiz for it.
      const isMade = messages.slice(0, at + 1).some((message) => savedWith(making, message));
      const now = { making, isMade, since, isAskedFor: false, quizId: null, isQuizUsed: false };
      all.set(skillId, now);
    }
    return all.get(skillId) ?? null;
  };
  for (const [at, message] of messages.entries()) {
    if (message.role === 'user') {
      // From the first that has no answer: the reply to that can have been lost.
      if (messages[at - 1]?.role !== 'user') since = message.createdAt;
      const picked = message.skillId ? placeOf(message.skillId, at) : null;
      if (!picked) continue;
      const quizId = picked.isQuizUsed ? null : picked.quizId;
      const anew = { isMade: false, isAskedFor: true, since, quizId, isQuizUsed: false };
      all.delete(picked.making.skillId);
      all.set(picked.making.skillId, { ...picked, ...anew });
      continue;
    }
    for (const skillId of recipesGot(message.steps)) {
      const now = placeOf(skillId, at);
      if (now) now.isAskedFor = true;
    }
    for (const now of all.values()) {
      if (!savedWith(now.making, message)) continue;
      now.isMade = true;
      now.isQuizUsed = now.quizId !== null;
    }
    for (const quizId of message.artifactIds) {
      const quiz = starting(quizId);
      const now = quiz?.skillId ? placeOf(quiz.skillId, at) : null;
      if (now && now.quizId !== quizId) Object.assign(now, { quizId, isQuizUsed: false });
    }
  }
  return [...all.values()].map(({ isQuizUsed: _isQuizUsed, ...now }) => now);
}

/**
 * What came of a starting quiz in its chat: whether the tutor has the result, and what it made or
 * changed since with `tools`, those of the study aid that the quiz was for.
 */
export function afterQuiz(
  messages: readonly Pick<ThreadMessage, 'role' | 'steps' | 'quizRef'>[],
  runId: string,
  tools: readonly string[],
): { isSent: boolean; made: { kind: 'artifact' | 'plugin_item'; id: string } | null } {
  const sent = messages.findIndex((m) => m.quizRef?.runId === runId && !m.quizRef.itemId);
  if (sent < 0) return { isSent: false, made: null };
  const made = messages.slice(sent + 1).flatMap(({ steps }) =>
    steps.flatMap(({ target, isError, toolName }) => {
      if (isError || !target || !tools.includes(toolName)) return [];
      const { kind, id } = target;
      return kind === 'artifact' || kind === 'plugin_item' ? [{ kind, id }] : [];
    }),
  );
  return { isSent: true, made: made.at(-1) ?? null };
}
