import {
  isPartUnderWay,
  stepOfPart,
  type WorkPlaceInWindow,
  type WorkSource,
} from '@fairuz/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import type * as next from 'fairuz/next';
import type { StartWorkProps, WorkProgress, WorkSheetsProps } from 'fairuz/next';
import { useMemo } from 'react';
import { useWork as useWorkWithTutor } from '../../components/guide/use-work.ts';
import { sheetOfStep, sheetsOf } from '../../components/guide/sheet-faces.ts';
import { WorkSheets as Sheets } from '../../components/guide/work-sheets.tsx';
import { StartLabel } from '../../components/guide/step-parts.tsx';
import { partFrom } from '../items/work-parts.ts';
import { useIsSecondClick } from '../../lib/double-click.ts';
import { itemOfPlugins, usePluginItemsData } from '../../state/plugin-items.ts';
import { usePlacesOf, useWorkPlaces, workPlacesQueryOptions } from '../../state/work-places.ts';
import { finishPart } from '../items/finish-part.ts';
import { Button } from './parts.tsx';
import { theApp } from './the-app.ts';

/** What a plugin has of the work on its items. Where they are is only to look at. */

const sourceOf = (id: string): WorkSource => ({ kind: 'plugin_item', id });

function progressOf(places: readonly WorkPlaceInWindow[]): ReadonlyMap<string, WorkProgress> {
  return new Map(
    places.flatMap(({ part, partId, ...place }) => {
      if (!part) return [];
      const isUnderWay = isPartUnderWay(part, place);
      const stepId = isUnderWay && part.isLaidOut ? stepOfPart(part, place).id : null;
      const isKnown = !isUnderWay && place.seconds > 0;
      const tookMinutes = isKnown ? Math.max(1, Math.round(place.seconds / 60)) : null;
      return [[partId, { stepId, isUnderWay, review: place.review, tookMinutes }] as const];
    }),
  );
}

export function useWork(itemId: string): ReadonlyMap<string, WorkProgress> | undefined {
  const { isSettled } = useWorkPlaces();
  const places = usePlacesOf(sourceOf(itemId));
  return useMemo(() => (isSettled ? progressOf(places) : undefined), [isSettled, places]);
}

export async function getWork(itemId: string): Promise<ReadonlyMap<string, WorkProgress>> {
  const known = { ...workPlacesQueryOptions, staleTime: Infinity };
  const places = await theApp().queryClient.fetchQuery(known);
  return progressOf(
    places.filter(({ source }) => source.kind === 'plugin_item' && source.id === itemId),
  );
}

/** As the server has it: what is done in the item itself names that. */
function partOnScreen(given: next.WorkPart, itemId: string) {
  const part = partFrom(given);
  const steps = part?.steps.map((step) =>
    step.doneIn && 'thisItem' in step.doneIn ? { ...step, doneIn: { itemId } } : step,
  );
  return part && steps && { ...part, steps };
}

/** The part as the plugin has it in its view, which can be ahead of what is saved. */
export function WorkSheets({ itemId, part: given, stepId, width }: WorkSheetsProps) {
  if (typeof given?.id !== 'string') {
    throw new TypeError('WorkSheets: `part` is one of those that `parts` gives.');
  }
  const shown = useSearch({ from: '__root__', select: (s) => s.projectId });
  const queryClient = useQueryClient();
  const places = usePlacesOf(sourceOf(itemId));
  const part = useMemo(() => partOnScreen(given, itemId), [given, itemId]);
  const place = places.find(({ partId }) => partId === given.id) ?? null;
  // On a page for all projects none is shown, and the plugin has its item from there.
  const projectId = place?.projectId ?? itemOfPlugins(queryClient, itemId)?.item.projectId ?? shown;
  if (!part || !projectId || sheetsOf(part).length === 0) return null;
  const at = part.steps.findIndex(({ id }) => id === stepId);
  return (
    <Sheets
      sourceId={itemId}
      part={part}
      place={place}
      projectId={projectId}
      width={width}
      front={at < 0 ? undefined : sheetOfStep(part, at)}
    />
  );
}

export const finishWork: typeof next.finishWork = (itemId, partId) =>
  finishPart(theApp().queryClient, { source: sourceOf(itemId), partId });

/** Only a click on a button of ours has the tutor speak. */
export function StartWork({
  itemId,
  partId,
  stepId,
  again,
  disabled,
  children,
  ...props
}: StartWorkProps) {
  const { open, busy } = useWorkWithTutor();
  const begun = useWork(itemId);
  const isUnderWay = begun?.get(partId)?.isUnderWay ?? false;
  const isSecondClick = useIsSecondClick();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const { items } = usePluginItemsData(projectId);
  if (items.find(({ id }) => id === itemId)?.inNote) return null;
  return (
    <Button
      {...props}
      // Until it is known what they have begun, it could begin that anew.
      disabled={disabled || busy || begun === undefined}
      onClick={() => {
        // They are at it once more already, or a second click would begin yet another try.
        const isAnew = again === true && !isUnderWay;
        if (!isSecondClick()) open({ source: sourceOf(itemId), partId }, { stepId, again: isAnew });
      }}
    >
      {children ?? <StartLabel isGoing={isUnderWay} />}
    </Button>
  );
}
