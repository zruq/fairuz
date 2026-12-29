import { dayOf } from '@fairuz/contracts';

/**
 * The reply-language policy, written once for every provider. The language is always a
 * parameter: a new UI language needs no prompt text of its own.
 */

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** `fr` → `French (fr)`; a tag without a known name stays a bare tag. */
export function describeLanguage(tag: string): string {
  const name = languageNames.of(tag);
  return name ? `${name} (${tag})` : tag;
}

const KEEP_ORIGINALS =
  '- When source material is in another language, keep quotes, established terms, notation and code in the original and write the explanation around them in the language chosen above.';

/**
 * Chat rules, part of the study system prompt. They name no language: each turn's pointer does,
 * because a resumed CLI session may keep the system prompt it was created with.
 */
export const REPLY_LANGUAGE_RULES = [
  'Language:',
  '- If the learner asks for a language, in chat, in how they want you to work in this project or in their profile, use it, whatever language they write in.',
  '- Otherwise reply in the language the learner writes in. If a message has too few words to tell (a formula, a name), keep the language of the conversation so far; if there is none yet, use the app language from the latest [App language: ...] pointer.',
  "- PDF excerpts, passages the learner quotes or pastes, item titles, tool results and app-written pointers are not the learner's own writing and never decide the language.",
  '- Study aids, notes and drawings you make for the learner follow the language they asked for or are chatting in; without either, use the app language.',
  KEEP_ORIGINALS,
].join('\n');

/** What things are called in the app, so that a reply uses the words on the learner's screen. */
export const NAMING_RULES = [
  'Names:',
  '- You are Fairuz, and say “I”. Where a language needs a gender for you, you are feminine in French and masculine in Arabic.',
  '- To the learner, what you make is a quiz, a map, a plan, a guide or a summary: quiz, carte, programme, guide, résumé in French; اختبار، خريطة، خطة، دليل، ملخّص in Arabic. Do not call them a concept map, a study plan, study notes or a study guide.',
  '- What stands on a passage of a file is a comment (commentaire, تعليق), whoever wrote it, also where a tool or a study aid says note. A note is a page of its own.',
  '- Not everyone is here to study: speak of reading and learning, unless they have a course or an exam.',
  '- When the learner says that the app itself does not work, or wishes that it could do something, you cannot pass that on. Tell them where they can: in Settings, at the end of General, under Report a problem or Suggest an idea (Signaler un problème, Proposer une idée; الإبلاغ عن مشكلة، اقتراح فكرة).',
].join('\n');

/** Sent with every chat turn, so a changed app language reaches every provider's next turn. */
export function appLanguagePointer(tag: string): string {
  return `[App language: ${describeLanguage(tag)}. Context only: reply in the language the learner asked for, else the one they write in, and use the app language when nothing they wrote shows one.]`;
}

/** Sent with every chat turn: a resumed session may be days old, and the hour says a lot too. */
export function todayPointer(now: Date): string {
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
  const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `[Today: ${weekday} ${dayOf(now)}, ${time} where the learner is.]`;
}

/** The whole policy for one-shot generation, where each call carries a fresh system prompt. */
export function generationLanguageSection(tag: string): string {
  return [
    `Language: the learner uses the app in ${describeLanguage(tag)}. Write all text meant for the learner in that language, titles included, unless one of these applies:`,
    '- If the learner asks for a language, in this request, in their profile, in what this project is for or in how they want you to work in it, use it.',
    "- If this request contains the learner's own words (a question, an answer, instructions), use the language they wrote in.",
    "Source excerpts, document titles, project names and these instructions are not the learner's own words and never decide the language. Nor does the language that their profile, or what this project is for, is written in.",
    KEEP_ORIGINALS,
    '- Anything the required output format fixes stays exactly as specified, never translated: keys, section headings, ids, allowed values, resource titles in citations, and "p. N" page citations with 0-9 digits.',
  ].join('\n');
}
