import {
  APPEND_TO_NOTE_TOOL,
  ASK_LEARNER_TOOL,
  CHANGE_NOTE_TOOL,
  DRAW_ON_PAGE_TOOL,
  drawnInResult,
  GET_RECIPE_TOOL,
  helpersInResult,
  AskLearnerToolInputSchema,
  COMMENT_ON_PASSAGES_TOOL,
  MARK_PASSAGES_TOOL,
  marksInResult,
  MERGE_TOPICS_TOOL,
  mergedInResult,
  type MessageStep,
  NOTE_ABOUT_FILES_TOOL,
  NoteAboutFilesToolInputSchema,
  type ProviderEvent,
  parseSandboxOutput,
  PROPOSE_SETUP_TOOL,
  SuggestFileTitlesToolInputSchema,
  readingInResult,
  searchHitPdfs,
  SetupProposalSchema,
  SHOW_REACTION_TOOL,
  pluginItemMadeIn,
  stepTargetFor,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
  SuggestStartsToolInputSchema,
  SUGGEST_TO_REMEMBER_TOOL,
  SuggestToRememberToolInputSchema,
  UPDATE_PURPOSE_TOOL,
  UpdatePurposeToolInputSchema,
  webPagesInResult,
} from '@fairuz/contracts';
import type { z } from 'zod';

/** Longest string kept in a stored step; tool inputs can carry whole pages or programs. */
const MAX_STRING = 2000;
const MAX_STEPS = 40;
/**
 * Read back from the chat later: its questions, proposal, recipes, marks and drawings, the topics it
 * merged, what it changed about the project and its files, and the notes it wrote. What a plugin saved
 * and what Python drew for the learner is kept as well, once the result says that there is something.
 */
const ALWAYS_KEPT = new Set<string>([
  ASK_LEARNER_TOOL,
  GET_RECIPE_TOOL,
  PROPOSE_SETUP_TOOL,
  MARK_PASSAGES_TOOL,
  COMMENT_ON_PASSAGES_TOOL,
  DRAW_ON_PAGE_TOOL,
  SUGGEST_TO_REMEMBER_TOOL,
  MERGE_TOPICS_TOOL,
  UPDATE_PURPOSE_TOOL,
  NOTE_ABOUT_FILES_TOOL,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
  APPEND_TO_NOTE_TOOL,
  CHANGE_NOTE_TOOL,
]);
/** Only sandbox checks keep their output: it is what the learner opens to see what was checked. */
const KEEP_OUTPUT = new Set(['run_python_sandbox']);

export function baseToolName(toolName: string): string {
  return toolName.replace(/^mcp__[^_]+(?:_[^_]+)*__/, '');
}

function shorten(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => shorten(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .slice(0, 30)
      .map(([k, v]) => [k, shorten(v, depth + 1)]),
  );
}

/** Read back from their step, so they are kept whole; their schemas limit their length. */
const KEPT_WHOLE: Record<string, z.ZodType | undefined> = {
  [ASK_LEARNER_TOOL]: AskLearnerToolInputSchema,
  [PROPOSE_SETUP_TOOL]: SetupProposalSchema,
  [SUGGEST_TO_REMEMBER_TOOL]: SuggestToRememberToolInputSchema,
  [UPDATE_PURPOSE_TOOL]: UpdatePurposeToolInputSchema,
  [NOTE_ABOUT_FILES_TOOL]: NoteAboutFilesToolInputSchema,
  [SUGGEST_FILE_TITLES_TOOL]: SuggestFileTitlesToolInputSchema,
  [SUGGEST_STARTS_TOOL]: SuggestStartsToolInputSchema,
};

function keptInput(toolName: string, input: unknown): unknown {
  const read = KEPT_WHOLE[toolName]?.safeParse(input);
  return read?.success ? read.data : shorten(input);
}

/** Collects a turn's tool calls and results into the steps stored with the tutor's reply. */
export class TurnStepRecorder {
  private readonly steps: MessageStep[] = [];
  private readonly byCallId = new Map<string, MessageStep>();
  private readonly reactions = new Set<string>();
  /** Those of a very long turn, by their call, until it is known whether they left something. */
  private readonly late = new Map<string, MessageStep>();

  /** A reaction is on the tutor's face, not a step of the reply: not shown as one, nor stored. */
  isReaction(event: ProviderEvent): boolean {
    // Forgotten with its result: a model may use the id again in the same turn.
    if (event.kind === 'tool.result') return this.reactions.delete(event.callId);
    if (event.kind !== 'tool.call') return false;
    if (baseToolName(event.toolName) !== SHOW_REACTION_TOOL) return false;
    this.reactions.add(event.callId);
    return true;
  }

  push(event: ProviderEvent): void {
    if (event.kind === 'tool.call') {
      const toolName = baseToolName(event.toolName);
      const isLate = this.steps.length >= MAX_STEPS && !ALWAYS_KEPT.has(toolName);
      const target = stepTargetFor(toolName, event.input);
      const step: MessageStep = {
        toolName,
        input: keptInput(toolName, event.input),
        isError: false,
        ...(target ? { target } : {}),
      };
      if (isLate) {
        this.late.set(event.callId, step);
        return;
      }
      this.steps.push(step);
      this.byCallId.set(event.callId, step);
    } else if (event.kind === 'tool.result') {
      const step = this.byCallId.get(event.callId) ?? this.madeLate(event);
      if (!step) return;
      step.isError = Boolean(event.isError);
      // The result names what the tool picked or created (e.g. the board it drew on).
      const target = step.isError ? null : stepTargetFor(step.toolName, step.input, event.output);
      if (target) step.target = target;
      else delete step.target;
      // The result itself is not kept, so note which PDFs a reply may cite from it.
      const foundIn = step.isError ? [] : searchHitPdfs(step.toolName, event.output);
      if (foundIn.length > 0) step.foundIn = foundIn;
      Object.assign(step, readingInResult(step.toolName, event.output));
      Object.assign(step, webPagesInResult(step.toolName, event.output));
      Object.assign(step, helpersInResult(step.toolName, event.output));
      if (!step.isError) {
        Object.assign(step, marksInResult(step.toolName, event.output));
        this.drew(step, event.output);
        Object.assign(step, mergedInResult(step.toolName, event.output));
      }
      if (KEEP_OUTPUT.has(step.toolName)) {
        // Unwrap before shortening: CLI providers send the result as JSON text, and cutting that
        // text would leave a check whose outcome can no longer be read.
        const check = parseSandboxOutput(event.output);
        step.output = shorten(check ?? event.output);
      }
    }
  }

  /**
   * What a plugin saved is opened from the reply, and says that it is there, however late it came. And
   * the reply can speak of a plot, which is seen only in its step.
   */
  private madeLate(event: Extract<ProviderEvent, { kind: 'tool.result' }>): MessageStep | null {
    const step = this.late.get(event.callId);
    this.late.delete(event.callId);
    if (!step || event.isError) return null;
    const isPlot =
      KEEP_OUTPUT.has(step.toolName) && parseSandboxOutput(event.output)?.showsPictures === true;
    if (!isPlot && !pluginItemMadeIn(step.toolName, event.output)) return null;
    this.steps.push(step);
    return step;
  }

  /** A drawing is one step's: the last that drew it, and none's once it is taken back. */
  private drew(step: MessageStep, output: unknown): void {
    const { drew, takenBack } = drawnInResult(step.toolName, output);
    for (const before of this.steps) {
      const id = before.drew?.drawingId;
      if (id !== undefined && (id === takenBack || id === drew?.drawingId)) delete before.drew;
    }
    if (drew) step.drew = drew;
  }

  list(): MessageStep[] {
    return this.steps.map((s) => ({ ...s }));
  }
}
