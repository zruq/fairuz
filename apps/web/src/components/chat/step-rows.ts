import {
  ASK_LEARNER_TOOL,
  DRAW_ON_PAGE_TOOL,
  GET_RECIPE_TOOL,
  GUIDE_READING_TOOL,
  type MessageStep,
  NOTE_ABOUT_FILES_TOOL,
  parseSandboxOutput,
  PROPOSE_SETUP_TOOL,
  type PythonPicture,
  type PythonSandboxResult,
  READ_WITH_HELPERS_TOOL,
  type ReadingLimit,
  type StepTarget,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
  SUGGEST_TO_REMEMBER_TOOL,
  UPDATE_PURPOSE_TOOL,
  type WebPage,
} from '@fairuz/contracts';
import {
  baseToolName,
  describeFailure,
  describeLookup,
  describePlot,
  describeReadingLimit,
  describeToolCall,
  describeUnderWay,
  stepTarget,
} from '../../lib/tool-labels.ts';
import { hasFailed, isCalculation, lastTries } from './tries.ts';

/** A step of a saved reply, or one that is still being done. */
export type LiveStep = MessageStep & { isUnderWay?: boolean };

/** Steps are plain things the tutor did. One that failed was worked around, so it stays quiet. */
export type StepTone = 'done' | 'failed';

export interface StepRow {
  key: string;
  label: string;
  tone: StepTone;
  /** A calculation, which the step opens to show. */
  calculation: PythonSandboxResult | null;
  /** Those it drew for the learner, who sees them without opening it. */
  pictures?: readonly PythonPicture[];
  /** What the step worked on; clicking the step opens it. */
  target: StepTarget | null;
  /** What a web search found; the step opens to list it. */
  webPages?: readonly WebPage[];
}

const CARDS: ReadonlySet<string> = new Set([
  ASK_LEARNER_TOOL,
  PROPOSE_SETUP_TOOL,
  SUGGEST_TO_REMEMBER_TOOL,
  UPDATE_PURPOSE_TOOL,
  NOTE_ABOUT_FILES_TOOL,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
]);

/**
 * The tutor's own business: a study aid that is picked shows nothing of its recipe either,
 * and what is read together shows in the book.
 */
export const isHidden = (toolName: string): boolean =>
  [GET_RECIPE_TOOL, GUIDE_READING_TOOL].includes(baseToolName(toolName));

/** The steps of a saved reply without those that show under it, as a card or a row, or not at all. */
export const withoutCards = (steps: readonly MessageStep[]): MessageStep[] =>
  // First, or a card would be gone that says that what failed was done after all.
  lastTries(steps).filter(
    (step) =>
      !isHidden(step.toolName) &&
      // What it drew has a row of its own, and what it could not draw is nothing to know of.
      baseToolName(step.toolName) !== DRAW_ON_PAGE_TOOL &&
      (step.isError || !(CARDS.has(step.toolName) || step.marked || step.merged)),
  );

export type ItemTitle = (target: StepTarget) => string | undefined;

/** With the file it was about at the end, unless it says so already. Isolated: its own direction. */
const withFile = (label: string, file: string | undefined): string =>
  file && !label.includes(file) ? `${label} · \u2068${file}\u2069` : label;

/**
 * `showsWork` lets calculations be opened. They hold the answers of a quiz that is still to be
 * taken, and alike steps that say nothing more are one row. `hidesSources` leaves out what was looked
 * up and where, for a reply that made such a quiz: a page or a search can give an answer away, too.
 */
export function toRows(
  steps: readonly LiveStep[],
  itemTitle?: ItemTitle,
  {
    namesFiles = false,
    showsWork = false,
    hidesSources = false,
  }: { namesFiles?: boolean; showsWork?: boolean; hidesSources?: boolean } = {},
): StepRow[] {
  const rows: StepRow[] = [];
  const limitsShown = new Set<ReadingLimit>();
  const isHelpers = (step: MessageStep) => baseToolName(step.toolName) === READ_WITH_HELPERS_TOOL;
  const lastHelpers = steps.findLastIndex((step) => isHelpers(step) && !step.isError);
  const addLimit = ({ limit }: MessageStep, i: number, key: string) => {
    // Helpers read on after it, so it kept nothing from being read.
    if (!limit || limitsShown.has(limit) || i < lastHelpers) return;
    limitsShown.add(limit);
    const label = describeReadingLimit(limit);
    rows.push({ key, label, tone: 'failed', calculation: null, target: null });
  };
  steps.forEach((step, i) => {
    // Refused for a limit: the limit is said once, not each page it was refused for.
    if (step.isError && step.limit) {
      addLimit(step, i, `${i}`);
      return;
    }
    const calculation = isCalculation(step) ? parseSandboxOutput(step.output) : null;
    const failed = hasFailed(step);
    const lookup = hidesSources ? describeLookup(step.toolName, step.input, failed) : null;
    const target = lookup ? null : stepTarget(step);
    // Quietly: the tutor usually works around it.
    const said =
      lookup ??
      (failed
        ? describeFailure(step.toolName, step.input, itemTitle)
        : ((step.isUnderWay ? describeUnderWay(step.toolName, step.input) : null) ??
          describeToolCall(
            step.toolName,
            step.input,
            // Its name now, in the interface language; the stored one once it was deleted.
            target && { ...target, title: itemTitle?.(target) ?? target.title },
            step,
          )));
    const webPages = lookup ? undefined : step.webPages;
    const opened = showsWork ? calculation : null;
    const plots = opened?.showsPictures ? (opened.pictures ?? []) : [];
    const file = namesFiles && target?.kind === 'pdf' ? target : null;
    // Only beside the plot: anywhere else these words would say that there is one to be seen later.
    const label =
      plots.length > 0 && !failed
        ? describePlot()
        : withFile(said, file ? (itemTitle?.(file) ?? file.title) : undefined);
    const previous = rows[rows.length - 1];
    // "Read page 89" twice in a row says nothing new; helpers read other pages each time.
    if (
      previous &&
      previous.label === label &&
      !opened &&
      !previous.calculation &&
      !isHelpers(step)
    ) {
      // Opened again to highlight a passage: the row shows that one.
      if (target?.passage) previous.target = target;
      const known = previous.webPages ?? [];
      const found = (webPages ?? []).filter(({ url }) => !known.some((p) => p.url === url));
      if (found.length > 0) previous.webPages = [...known, ...found];
      addLimit(step, i, `${i}-limit`);
      return;
    }
    rows.push({
      key: `${i}`,
      label,
      tone: failed ? 'failed' : 'done',
      calculation: opened,
      target,
      ...(plots.length > 0 ? { pictures: plots } : {}),
      ...(webPages ? { webPages } : {}),
    });
    addLimit(step, i, `${i}-limit`);
  });
  return rows;
}
