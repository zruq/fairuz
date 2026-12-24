import { msg, ph, plural } from '@lingui/core/macro';
import {
  DEFAULT_NOTE_TITLE,
  defaultTitleNumber,
  NEW_CHAT_TITLE,
  type NotePage,
  pageTitleSource,
  savedItemsIn,
  type PluginItem,
  SETUP_CHAT_TITLE,
  SIDE_CHAT_TITLE,
  type SkillDefinition,
  type SkillTranslation,
  type Thread,
  type ThreadMessage,
  TUTOR_NOTE_TITLE,
} from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';
import { itemKind } from '../plugins/plugins.ts';
import { pageName } from './page-names.ts';

/**
 * Names and texts Fairuz stores in English, in the interface language. Anything the learner
 * or the tutor wrote comes back unchanged.
 */

function pageTitle(source: string, page: string): string {
  return i18n._(
    msg({
      message: `${ph({ title: source })}, p. ${page}`,
      comment: 'Name for a passage without text: the PDF’s title and the page number',
    }),
  );
}

export const itemDisplayTitle = (item: PluginItem): string =>
  itemKind(item)?.displayTitle(item) ?? item.title;

export function noteDisplayTitle(page: Pick<NotePage, 'title' | 'anchor'>): string {
  if (page.anchor) {
    const source = pageTitleSource(page.title, page.anchor.pageNum);
    return source
      ? pageTitle(source, pageName(page.anchor.resourceId, page.anchor.pageNum))
      : page.title;
  }
  if (page.title === TUTOR_NOTE_TITLE) {
    return i18n._(msg({ message: 'Notes from Fairuz', context: 'note' }));
  }
  const n = defaultTitleNumber(page.title, DEFAULT_NOTE_TITLE);
  if (n === null) return page.title;
  return n === 1
    ? i18n._(msg({ message: 'Notes', context: 'tab' }))
    : i18n._(msg({ message: `Notes ${n}`, comment: 'Default name, e.g. “Notes 2”' }));
}

/** A chat's own name. Lists use `chatDisplayTitle`, which also tells side chats apart. */
export function threadDisplayTitle(
  thread: Pick<Thread, 'title' | 'scope' | 'resourceId' | 'pageNum'>,
): string {
  if (thread.title === SIDE_CHAT_TITLE) return i18n._(msg`Side chat`);
  if (thread.title === NEW_CHAT_TITLE) return i18n._(msg`New chat`);
  if (thread.title === SETUP_CHAT_TITLE) {
    return i18n._(msg({ message: 'Getting started', comment: 'Name of a project’s first chat' }));
  }
  if (thread.scope === 'anchor' && thread.pageNum !== null) {
    const source = pageTitleSource(thread.title, thread.pageNum);
    if (source) return pageTitle(source, pageName(thread.resourceId, thread.pageNum));
  }
  return thread.title;
}

/** A message's Markdown, with the replies Fairuz writes itself translated. */
export function messageDisplayContent(
  message: Pick<ThreadMessage, 'content' | 'artifactIds' | 'role'>,
): string {
  const count = message.role === 'assistant' ? savedItemsIn(message) : null;
  if (count === null) return message.content;
  return i18n._(
    msg({
      message: plural(count, { one: 'Saved # item.', other: 'Saved # items.' }),
      comment: 'Stands in for a tutor reply that only saved quizzes or notes',
    }),
  );
}

/** A Skill's own `fr:` / `ar:` text for the active language, over its English. */
export function skillText(skill: SkillDefinition): {
  label: string;
  description: string;
  /** What the learner says by picking it. */
  message: string;
} {
  const { frontmatter } = skill;
  const translation: SkillTranslation | undefined =
    i18n.locale === 'fr' ? frontmatter.fr : i18n.locale === 'ar' ? frontmatter.ar : undefined;
  const label =
    translation?.chipLabel ?? translation?.name ?? frontmatter.chipLabel ?? frontmatter.name;
  return {
    label,
    description: translation?.description ?? frontmatter.description,
    message: translation?.message ?? frontmatter.message ?? label,
  };
}
