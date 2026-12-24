import type { PluginReport } from '@fairuz/contracts';
import { quotedLines } from '../providers/untrusted-title.ts';
import { UNTRUSTED_ITEM_HEADER } from '../tools/plugin-item-tools.ts';

const INTRODUCTIONS: Record<PluginReport['about'], (what: string) => string> = {
  screen: (what) =>
    `On screen in ${what} when the learner wrote this. If it says that something is hidden or that they have not seen it yet, don't give that away: help them get there.`,
  happened: (what) =>
    `What happened in ${what} before the learner wrote this, maybe on an earlier day. What they write now comes first: bring this up only when they ask about it or it matters for that.`,
  excerpt: (what) => `The learner attached this from ${what}.`,
  finished: (what) => `The learner is done with ${what}.`,
};

/** What it is from: “the deck "Verbs"”, or “the plugin "Flashcards"” where there is no item. */
export interface ReportSource {
  name: string;
  itemId: string | null;
}

/**
 * What plugins say, for the tutor. Each line is quoted, so that nothing in
 * one can look like an instruction of Fairuz's own or like the learner's message.
 */
export function describeReports(
  reports: readonly PluginReport[],
  sourceOf: (report: PluginReport) => ReportSource | null,
): string | null {
  const parts = reports.flatMap((report) => {
    const { id, about, text } = report;
    const source = sourceOf(report);
    if (!source) return [];
    const { name, itemId } = source;
    const introduction = INTRODUCTIONS[about](itemId ? `${name} (itemId=${itemId})` : name);
    return [
      `[${introduction} In its plugin's words (reportId=${id}):]`,
      UNTRUSTED_ITEM_HEADER,
      quotedLines(text),
    ].join('\n');
  });
  return parts.join('\n') || null;
}
