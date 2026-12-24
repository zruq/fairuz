import {
  compareStarts,
  foldQuery,
  type ReadingText,
  type TextPlace,
  type TextStart,
} from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { foundInTextQueryOptions } from '../../state/query-options.ts';
import type { FoundText } from '../pdf/find-bar.tsx';

/** Typing settles for this long before the search starts. */
const TYPING_MS = 120;
const NOTHING: readonly TextPlace[] = [];

export interface TextSearch extends FoundText {
  /** Every match, in order, and the one being shown. */
  places: readonly TextPlace[];
  current: TextPlace | null;
}

/** “Find in this file” in its text. The first match shown is the nearest from where it starts. */
export function useTextSearch({
  resourceId,
  text,
  query,
  startAt,
  onShow,
}: {
  resourceId: string;
  text: ReadingText;
  /** Empty when the learner is not searching. */
  query: string;
  startAt: () => TextStart;
  /** `stepped`: the learner asked for this match, rather than typed something that finds it. */
  onShow: (place: TextPlace, stepped: boolean) => void;
}): TextSearch {
  const active = useMemo(() => foldQuery(query) !== '', [query]);
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(active ? query : ''), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [active, query]);
  const { data, isError } = useQuery(foundInTextQueryOptions(resourceId, text, settled));
  const isDone = settled === query && (data !== undefined || isError);
  const places = (active && data?.places) || NOTHING;
  const [at, setAt] = useState<{ of: readonly TextPlace[]; index: number } | null>(null);
  const current = (at?.of === places && places[at.index]) || null;

  const show = useEffectEvent((index: number, stepped: boolean) => {
    const place = places[index];
    if (!place) return;
    setAt({ of: places, index });
    onShow(place, stepped);
  });
  const showNearest = useEffectEvent(() => {
    const from = startAt();
    const next = places.findIndex(
      ({ part, start }) => compareStarts({ part, at: start }, from) >= 0,
    );
    show(Math.max(0, next), false);
  });
  useEffect(() => showNearest(), [places]);

  return {
    active,
    total: places.length,
    more: active && (data?.more ?? false),
    position: current && at ? at.index + 1 : 0,
    done: isDone,
    hasText: text.parts.some(({ length }) => length > 0),
    step: (direction) => {
      if (places.length === 0) return;
      const from = current && at ? at.index : -1;
      show((from + direction + places.length) % places.length, true);
    },
    places,
    current,
  };
}
