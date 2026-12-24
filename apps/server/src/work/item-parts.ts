import {
  type PluginItem,
  type PluginManifest,
  startOf,
  WORK_SKILL_ID,
  type WorkPages,
  type WorkPart,
  type WorkStep,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { quoteUntrustedTitle } from '../providers/untrusted-title.ts';
import { quote } from './work-pointers.ts';
import type { FoundPart } from './work-service.ts';

/**
 * The items of plugins as something to work on, by what each plugin said of them when they
 * were saved: no code of a plugin runs here, so all of it is known without a window.
 */
export class ItemParts {
  private readonly db: FairuzDatabase;
  private readonly plugins: () => readonly PluginManifest[];

  constructor(db: FairuzDatabase, plugins: () => readonly PluginManifest[]) {
    this.db = db;
    this.plugins = plugins;
  }

  /**
   * Null for what is out of sight: of a plugin that is off, or that is on and does not run, as when it
   * has a mistake in it. One in a note has no tab to go back to.
   */
  private item(itemId: string): (PluginItem & { projectId: string }) | null {
    const item = this.db.items.get(itemId);
    if (!item?.projectId || item.inNote || !this.db.isPluginOn(item.pluginId)) return null;
    return this.pluginOf(item) ? { ...item, projectId: item.projectId } : null;
  }

  private pluginOf({ pluginId }: PluginItem): PluginManifest | undefined {
    return this.plugins().find(({ id }) => id === pluginId);
  }

  /** Why this can't be the quiz of a part, for the tutor. Null when it can. */
  whyNoQuiz(projectId: string, quizId: string): string | null {
    const quiz = this.db.getArtifact(quizId);
    if (quiz?.projectId !== projectId || quiz.primitive !== 'assessment') {
      return `Quiz not found in project: ${quizId}`;
    }
    const isStart = startOf(quiz, (aid) =>
      this.plugins().some(({ severalReplies = [] }) => severalReplies.includes(aid)),
    );
    return isStart
      ? `${quizId} is a starting quiz: it asks about all that is made after it, so it is the quiz of no part. Make a new one for the part when they get to it.`
      : null;
  }

  list(itemId: string): WorkPart[] {
    const item = this.item(itemId);
    if (!item) return [];
    return this.db.items.partsOf(itemId).map((part) => this.withWhatIsThere(part, item));
  }

  /** What the plugin named can be deleted since, or never have been that, and it need not know. */
  private withWhatIsThere(
    part: WorkPart,
    { id, projectId }: { id: string; projectId: string },
  ): WorkPart {
    const pages = (at: WorkPages | null) =>
      at && this.db.getResource(at.resourceId)?.projectId === projectId ? at : null;
    return {
      ...part,
      pages: pages(part.pages),
      quizId: part.quizId && !this.whyNoQuiz(projectId, part.quizId) ? part.quizId : null,
      steps: part.steps.map((step): WorkStep => {
        const doneIn = step.doneIn && 'thisItem' in step.doneIn ? { itemId: id } : step.doneIn;
        const itemId = doneIn && 'itemId' in doneIn ? doneIn.itemId : null;
        const isMissing = itemId !== null && !this.db.items.getShown(projectId, itemId);
        return {
          ...step,
          pages: pages(step.pages),
          doneIn: isMissing ? null : doneIn,
          isMissing,
        };
      }),
    };
  }

  find(itemId: string, partId: string): FoundPart | null {
    return this.finder(itemId)(partId);
  }

  /** The item is read once: it can have hundreds of parts, and many that were begun. */
  finder(itemId: string): (partId: string) => FoundPart | null {
    const item = this.item(itemId);
    if (!item) return () => null;
    const { projectId, pluginId, kind, title } = item;
    const saved = new Map(this.db.items.partsOf(itemId).map((part) => [part.id, part]));
    const ownRecipe = this.pluginOf(item)?.workRecipes?.[kind] ?? '';
    return (partId) => {
      const was = saved.get(partId);
      if (!was) return null;
      const part = this.withWhatIsThere(was, item);
      return {
        projectId,
        part,
        skillId: WORK_SKILL_ID,
        ownRecipe,
        isQuizGone: was.quizId !== null && part.quizId === null,
        words: {
          called: 'part',
          intro: `This chat works on one part of ${quoteUntrustedTitle(title)} (itemId=${itemId}, plugin=${pluginId}): ${quoteUntrustedTitle(part.title)} (partId=${quote(part.id)}).`,
          layOut:
            'Its steps are not laid out yet. When your recipe says with what, do that before anything else; if not, go through it with them in this chat.',
          state: part.isDone ? 'done' : 'not done yet',
          others: 'Chats about what belongs with it',
        },
      };
    };
  }
}
