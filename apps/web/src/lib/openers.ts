import {
  findPrintedPage,
  type ProjectStart,
  READ_TOGETHER_SKILL_ID,
  type Resource,
} from '@fairuz/contracts';
import type { MessageDescriptor } from '@lingui/core';
import { msg, ph } from '@lingui/core/macro';
import { i18n } from '../i18n/i18n.ts';
import { isolate } from './isolate.ts';
import { sectionAt, SITTING_PAGES } from './outline.ts';

/** Something to say to the tutor in a chat with nothing in it yet. */
export interface Opener {
  /** In the learner's words, as it goes out. */
  message: string;
  /** The study aid it starts. */
  skillId?: string;
  /** The file it begins in, for what the tutor suggested. */
  begins?: Pick<ProjectStart, 'resourceId' | 'page'>;
}

/** What is there to talk about, as far as what to say about it goes. */
export type Topic =
  /** A tutor reply, in a chat beside it. */
  | { kind: 'reply' }
  /** One passage waiting in the message box, which can have a note of its own. */
  | { kind: 'passage' }
  /** Something else there, such as pictures or several passages. */
  | { kind: 'attached' }
  | {
      kind: 'page';
      /** On its cover or in what comes before the text. */
      isFront: boolean;
      /** The chapter or section the page is in. */
      section: string | null;
      /** What plugins offer on the first pages of a file. */
      atFront: readonly Opener[];
    }
  | { kind: 'note' }
  /** What a plugin has to say about it, when it brings something. */
  | { kind: 'plugin_item'; openers: readonly Opener[] }
  | { kind: 'mistake'; isByHeart: boolean }
  | { kind: 'quiz'; state: 'new' | 'perfect' | 'missed' }
  /** Nothing is open, or the chat covers it. */
  | {
      kind: 'project';
      /** Something in it has work on days, such as a plan. */
      hasDays: boolean;
      /** What plugins make for a project as a whole, as far as it has none yet. */
      toMake: readonly Opener[];
    }
  /** Something that has offers of its own, or is best left alone. */
  | { kind: 'none' };

const MAX_OPENERS = 3;

export const QUIZ = 'practice-drill';
export const CHECK = 'diagnostic-quiz';
export const READ = READ_TOGETHER_SKILL_ID;

const say = (message: MessageDescriptor, skillId?: string): Opener => ({
  message: i18n._(message),
  ...(skillId ? { skillId } : {}),
});

/** What the learner can say about it with one click, the likeliest first. */
export function openersFor(topic: Topic, starts: readonly ProjectStart[] = []): Opener[] {
  return allOpeners(topic, starts).slice(0, MAX_OPENERS);
}

function allOpeners(topic: Topic, starts: readonly ProjectStart[]): Opener[] {
  const own = starts.map(({ message, resourceId, page, skillId }) => ({
    message,
    ...(skillId ? { skillId } : {}),
    ...(resourceId ? { begins: { resourceId, page } } : {}),
  }));
  switch (topic.kind) {
    case 'reply':
      return [
        say(msg`Explain this more simply`),
        say(msg`Why is this true?`),
        say(msg`Give me an example`),
      ];
    case 'passage':
      return [
        say(msg`Explain it more simply`),
        say(
          msg({
            message: 'Write a comment on it',
            comment:
              'Message to the tutor, about a passage. The comment is then in the margin beside it',
          }),
        ),
        say(msg`Ask me a question about it`),
      ];
    case 'attached':
      return [
        say(msg`Explain it more simply`),
        say(msg`Give me an example`),
        say(msg`Ask me a question about it`),
      ];
    case 'page':
      if (topic.isFront) {
        return [
          ...own,
          say(msg`What is this about?`),
          ...topic.atFront,
          say(msg`Go through it with me`, READ),
        ];
      }
      return [
        say(msg`Explain this page`),
        ...(topic.section
          ? aboutSection(topic.section)
          : [say(msg`Go through it with me`, READ), say(msg`Quiz me on this page`, QUIZ)]),
      ];
    case 'note':
      return [
        say(msg`Check what I wrote`),
        say(msg`What’s missing?`),
        say(msg`Quiz me on this note`, QUIZ),
      ];
    case 'plugin_item':
      return topic.openers.length > 0
        ? [...topic.openers]
        : [
            say(msg`Go through it with me`),
            say(msg`What’s missing?`),
            say(msg`Quiz me on this`, QUIZ),
          ];
    case 'mistake':
      // Its answer is covered until they have tried.
      if (topic.isByHeart) return [say(msg`How can I remember this?`)];
      return [
        say(msg`Explain it another way`),
        say(msg`Give me an example`),
        say(msg`Why is this easy to get wrong?`),
      ];
    case 'quiz':
      if (topic.state === 'new') return [say(msg`What should I go over first?`)];
      return topic.state === 'missed'
        ? [
            say(msg`Go over what I got wrong`),
            say(msg`Ask me more like those`, QUIZ),
            say(msg`What should I read again?`),
          ]
        : [say(msg`Ask me something harder`, QUIZ), say(msg`What should I learn next?`)];
    case 'project':
      return [
        ...own,
        topic.hasDays ? say(msg`What should I do today?`) : say(msg`Where should I start?`),
        say(msg`Check what I already know`, CHECK),
        ...topic.toMake,
      ];
    case 'none':
      return [];
  }
}

function aboutSection(title: string): Opener[] {
  const section = isolate(title);
  return [
    say(
      msg({
        message: `Guide me through “${ph({ section })}”`,
        comment: 'Message to the tutor. {section} is the title of a chapter or section',
      }),
      READ,
    ),
    say(
      msg({
        message: `Quiz me on “${ph({ section })}”`,
        comment: 'Message to the tutor. {section} is the title of a chapter or section',
      }),
      QUIZ,
    ),
  ];
}

/** A title longer than this makes a request nobody would write. */
const LONGEST_TITLE = 48;
/** Shorter files have no front to speak of: what they say starts on their first page. */
const SHORTEST_WITH_FRONT = 4;

/** Too long for one sitting. */
export const isLong = ({ pageCount }: Pick<Resource, 'pageCount'>): boolean =>
  pageCount > SITTING_PAGES;

/** The page of a file that is being read. */
export function pageTopic(
  { kind, toc, pageCount }: Pick<Resource, 'kind' | 'toc' | 'pageCount'>,
  page: number,
  /** The numbers printed on its pages, when it has any. */
  labels: readonly string[],
  atFront: readonly Opener[] = [],
): Topic {
  const first = findPrintedPage(labels, '1')[0] ?? 1;
  // Photos have no cover: the first is a page like the others.
  const hasFront = pageCount >= SHORTEST_WITH_FRONT && kind !== 'images';
  const section = sectionAt(toc, page, pageCount);
  return {
    kind: 'page',
    isFront: hasFront && (page === 1 || page < first),
    section: section && section.length <= LONGEST_TITLE ? section : null,
    atFront,
  };
}
