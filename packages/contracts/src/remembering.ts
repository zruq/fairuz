import { z } from 'zod';
import type { MessageStep, RememberedIn } from './domain.ts';
import { inParagraphs } from './paragraphs.ts';
import { PROJECT_TUTOR_NOTE_MAX_CHARS } from './project-setup.ts';

/** A line about how to help the learner, which the tutor offers to keep and they decide on. */

export const SUGGEST_TO_REMEMBER_TOOL = 'suggest_to_remember';
export const REMEMBERED_LINE_MAX_CHARS = 200;

/** Where it would count: this project's note for the tutor, or the learner's about themselves. */
export const REMEMBER_PLACES = ['project', 'everywhere'] as const;
export const RememberPlaceSchema = z.enum(REMEMBER_PLACES);
export type RememberPlace = z.infer<typeof RememberPlaceSchema>;

/**
 * The learner accepts what they see, so nothing that is not seen: no control characters, none that
 * turn the reading direction around, no invisible copies of letters. After a character that is seen
 * there may be one of those that some languages and emoji need: a joiner or a direction mark, after
 * a sign that asks for the colored form.
 */
const PLAIN_LINE =
  /^[\u{200E}\u{200F}]?(?:[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]\u{FE0F}?[\u{200C}-\u{200F}\u{061C}]?)+$/u;
/** Spaces of any width in a row, which part the end of a line from the rest. */
const SPACES = /[\p{Zs}\u{2800}](?:\u{FE0F}?[\u{200C}-\u{200F}\u{061C}]?[\p{Zs}\u{2800}])+/gu;

/** Text from the tutor that stays: what is seen of it is all there is. */
export const plainLineSchema = (maxChars: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxChars)
    .regex(PLAIN_LINE, 'One line of plain text only')
    .transform((line) => line.replace(SPACES, ' '));

/** The same in paragraphs, which the learner may have written it in. */
export const plainTextSchema = (maxChars: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxChars)
    .transform((text) => text.split(/\s*\n\s*/))
    .pipe(z.array(plainLineSchema(maxChars)))
    .transform((lines) => lines.join('\n'));

/** The same for a text that the learner has in an editor, with its lists (`inParagraphs`). */
export const editorTextSchema = (maxChars: number) => {
  const words = plainLineSchema(maxChars);
  return z
    .string()
    .refine(
      (text) => text.split('\n').every((line) => !line.trim() || words.safeParse(line).success),
      'Plain text only',
    )
    .transform((text) =>
      inParagraphs(text).replace(/\S.*/g, (line) => words.safeParse(line).data ?? line),
    )
    .pipe(z.string().min(1).max(maxChars));
};

/** A line that can be kept. */
export const RememberedLineSchema = plainLineSchema(REMEMBERED_LINE_MAX_CHARS);

export const SuggestToRememberToolInputSchema = z.object({
  line: RememberedLineSchema,
  where: RememberPlaceSchema,
  /** Whole sentences of the note there, word for word, that `line` takes the place of. */
  replaces: z
    .string()
    .trim()
    .max(PROJECT_TUTOR_NOTE_MAX_CHARS)
    .nullish()
    .transform((words) => words || undefined),
});
export type SuggestToRememberToolInput = z.infer<typeof SuggestToRememberToolInputSchema>;

export interface RememberSuggestion extends SuggestToRememberToolInput {
  /** What the learner did with it; null while it is on offer. */
  answer: RememberedIn | null;
  /** Whether that added the line to the note, rather than finding it there. */
  wrote: boolean;
  /** Whether it took the place of what it `replaces`, which was still there. */
  replaced: boolean;
}

const isSuggestion = (step: Pick<MessageStep, 'toolName' | 'isError'>) =>
  step.toolName === SUGGEST_TO_REMEMBER_TOOL && !step.isError;

/** What a reply offers to remember. */
export function rememberSuggestion(steps: readonly MessageStep[]): RememberSuggestion | null {
  const step = steps.find(isSuggestion);
  const input = SuggestToRememberToolInputSchema.safeParse(step?.input);
  return input.success
    ? {
        ...input.data,
        answer: step?.remembered ?? null,
        wrote: step?.wroteLine ?? false,
        replaced: step?.replacedWords ?? false,
      }
    : null;
}

/** The steps of a reply after the learner decided on what it offers to remember. */
export function withRememberAnswer(
  steps: readonly MessageStep[],
  {
    answer,
    wrote = false,
    replaced = false,
  }: { answer: RememberedIn | null; wrote?: boolean; replaced?: boolean },
): MessageStep[] {
  const at = steps.findIndex(isSuggestion);
  const decided = {
    remembered: answer ?? undefined,
    wroteLine: wrote || undefined,
    replacedWords: replaced || undefined,
  };
  return steps.map((step, i) => (i === at ? { ...step, ...decided } : step));
}

/** Whether a note for the tutor says `line`, on a line of its own or within one. */
export function noteHasLine(note: string, line: string): boolean {
  return note.includes(line);
}

/** `note` with `line` at its end, as a paragraph of its own. */
export function appendNoteLine(note: string, line: string): string {
  const existing = note.trimEnd();
  return existing ? `${existing}\n\n${line}` : line;
}

/**
 * `note` without the last line that says exactly `line`; null when none does, since the learner has
 * changed it meanwhile.
 */
export function withoutNoteLine(note: string, line: string): string | null {
  const lines = note.split('\n');
  const at = lines.findLastIndex((one) => one.trim() === line);
  if (at < 0) return null;
  lines.splice(at, 1);
  // The blank line that set it apart goes with it.
  if (at > 0 && !lines[at - 1]?.trim()) lines.splice(at - 1, 1);
  return lines.join('\n').trim();
}

/** The end of a sentence, with a quote or a bracket after it. After the second kind no space follows. */
const ENDS = /[\p{Sentence_Terminal}…]["'”’»)]*$/u;
const ENDS_WITHOUT_SPACE = /[。！？｡][」』）]*$/u;
/** Up to where the words of a line begin, also in a list. */
const LINE_BEGINS = /(?:^|\n)[ \t]*(?:(?:[-*+•]|\d+[.)])[ \t]+)?$/u;

/** Whether one sentence ends and another begins, or a line does, where these two meet. */
function isBetweenSentences(left: string, right: string): boolean {
  const said = left.trimEnd();
  return (
    LINE_BEGINS.test(left) ||
    /^[ \t]*(?:\r?\n|$)/u.test(right) ||
    ENDS_WITHOUT_SPACE.test(said) ||
    (ENDS.test(said) && (said !== left || /^\s/u.test(right)))
  );
}

/** Where `note` says `sentences`, which may be several, and not as a part of a longer one. */
function placeOfSentences(note: string, sentences: string): number {
  let at = sentences ? note.indexOf(sentences) : -1;
  while (at >= 0) {
    const [before, after] = [note.slice(0, at), note.slice(at + sentences.length)];
    if (isBetweenSentences(before, sentences) && isBetweenSentences(sentences, after)) break;
    at = note.indexOf(sentences, at + 1);
  }
  return at;
}

/**
 * `note` with `to` in the place of the sentences `from`, and the rest as it was. Null when it does not
 * say them, or could not be put back the same way: then `to` is no sentence, or is there already.
 */
export function withSentencesReplaced(note: string, from: string, to: string): string | null {
  const at = placeOfSentences(note, from);
  if (at < 0) return null;
  const changed = `${note.slice(0, at)}${to}${note.slice(at + from.length)}`;
  return placeOfSentences(changed, to) === at ? changed : null;
}
