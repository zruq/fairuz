import {
  DRAW_ON_PAGE_TOOL,
  drawnInResult,
  GET_RECIPE_TOOL,
  helpersInResult,
  marksInResult,
  readingInResult,
  REPLY_BEGINS_CHARS,
  webPagesInResult,
} from '@fairuz/contracts';
import { useMemo } from 'react';
import { baseToolName, describeUnderWay } from '../../lib/tool-labels.ts';
import type { StreamingTurnState } from '../../state/workbench-store.ts';
import { isHidden, type LiveStep } from './step-rows.ts';
import { hasFailed, lastTries } from './tries.ts';

export interface PermissionNote {
  id: string;
  approved: boolean;
  blockedByPolicy: boolean;
}

/** A drawing that was put right is one step, and what came to nothing is none. */
const withOneStepForEach = (steps: readonly LiveStep[]): LiveStep[] =>
  steps.filter(({ toolName, drew, isUnderWay }, i) => {
    if (baseToolName(toolName) !== DRAW_ON_PAGE_TOOL) return true;
    if (!drew) return isUnderWay === true;
    return !steps.slice(i + 1).some((later) => later.drew?.drawingId === drew.drawingId);
  });

/**
 * What failed may be tried again, so until the reply is there it looks as while it was being done. Not
 * what was refused for a limit, which says so once and stays.
 */
const asIfUnderWay = (step: LiveStep): LiveStep =>
  hasFailed(step) && !step.limit
    ? { toolName: step.toolName, input: step.input, isError: false, isUnderWay: true }
    : step;

/**
 * What the tutor has done so far, shaped like the steps saved with a finished reply. While there is
 * none, the chat says that it is thinking.
 */
export function useLiveSteps({
  toolEvents,
  writing,
  text = '',
}: Partial<Pick<StreamingTurnState, 'toolEvents' | 'writing' | 'text'>> = {}): {
  liveSteps: LiveStep[];
  permissionNotes: PermissionNote[];
  /** The study aids whose recipe it got. That is no step to be seen. */
  recipes: string[];
} {
  // What it writes before it draws, or in a word before it puts that right, is not its reply yet.
  const isWriting = text.length - (toolEvents?.at(-1)?.textBefore ?? 0) >= REPLY_BEGINS_CHARS;
  return useMemo(() => {
    const steps: LiveStep[] = [];
    const byCall = new Map<string, LiveStep>();
    const notes: PermissionNote[] = [];
    const recipes: string[] = [];
    for (const ev of toolEvents ?? []) {
      if (ev.kind === 'tool.call') {
        const callId = ev.id.replace(/_call$/, '');
        // A model may use an id again in the same turn: the result to come is not the earlier step's.
        byCall.delete(callId);
        if (baseToolName(ev.toolName ?? '') === GET_RECIPE_TOOL) {
          const { skillId } = (ev.input ?? {}) as { skillId?: unknown };
          if (typeof skillId === 'string') recipes.push(skillId);
        }
        if (isHidden(ev.toolName ?? '')) continue;
        const step: LiveStep = {
          toolName: ev.toolName ?? '',
          input: ev.input,
          isError: false,
          isUnderWay: true,
        };
        steps.push(step);
        byCall.set(callId, step);
      } else if (ev.kind === 'tool.result') {
        const step = byCall.get(ev.id.replace(/_res$/, ''));
        if (!step) continue;
        step.isUnderWay = false;
        step.isError = Boolean(ev.isError);
        try {
          step.output = JSON.parse(ev.detail);
          const toolName = baseToolName(step.toolName);
          Object.assign(step, readingInResult(toolName, step.output));
          Object.assign(step, webPagesInResult(toolName, step.output));
          Object.assign(step, helpersInResult(toolName, step.output));
          if (!step.isError) {
            Object.assign(step, marksInResult(toolName, step.output));
            const { drew, takenBack } = drawnInResult(toolName, step.output);
            for (const one of steps) if (one.drew?.drawingId === takenBack) delete one.drew;
            if (drew) step.drew = drew;
            // Until it writes on, it looks at what it drew.
            const looksAgain = drew && (step.output as { picture?: unknown }).picture;
            if (looksAgain && !isWriting && ev === toolEvents?.at(-1)) step.isUnderWay = true;
          }
        } catch {
          // Output is optional: the step still reads fine without it.
        }
      } else {
        notes.push({
          id: ev.id,
          approved: Boolean(ev.approved),
          blockedByPolicy: !ev.approved && ev.source === 'policy',
        });
      }
    }
    // Only what takes long has words for it: anything else is there a moment later anyway.
    if (writing && describeUnderWay(writing)) {
      steps.push({ toolName: writing, input: {}, isError: false, isUnderWay: true });
    }
    const liveSteps = lastTries(withOneStepForEach(steps)).map(asIfUnderWay);
    return { liveSteps, permissionNotes: notes, recipes };
  }, [toolEvents, writing, isWriting]);
}
