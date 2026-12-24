import { READ_PAGES_PER_CALL, type Resource } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { readPagesQueryOptions } from '../../state/query-options.ts';
import { useRpcReady } from '../../state/use-workbench-data.ts';
import { useWorkbenchStore } from '../../state/workbench-store.ts';
import type { OpenPdf } from './use-pdf-document.ts';

/** The pages asked for at once, those nearest to the one the learner is on first. */
export function nextToFetch(
  read: readonly number[],
  has: (page: number) => boolean,
  page: number,
): number[] {
  return read
    .filter((number) => !has(number))
    .sort((a, b) => Math.abs(a - page) - Math.abs(b - page))
    .slice(0, READ_PAGES_PER_CALL);
}

/**
 * Gives an open PDF the text of the pages that were read from their picture, as it comes in.
 * `newText` has the pages that got one last; `left` is how many are still to be read.
 */
export function useReadPages(
  resource: Resource,
  pdf: OpenPdf | null,
  page: number,
): { newText: readonly number[]; left: number } {
  const ready = useRpcReady();
  const client = useWorkbenchStore((s) => s.rpcClient);
  const { data } = useQuery(readPagesQueryOptions(resource, ready));
  const [newText, setNewText] = useState<readonly number[]>([]);
  const latestPage = useRef(page);
  latestPage.current = page;

  useEffect(() => {
    if (!pdf || !client || !data) return;
    let cancelled = false;
    const fetchAll = async () => {
      while (!cancelled) {
        const wanted = nextToFetch(data.pageNums, pdf.isSeen, latestPage.current);
        if (wanted.length === 0) return;
        const pages = await client.getReadPageWords(resource.id, wanted);
        if (cancelled || pages.length === 0) return;
        pdf.putSeen(pages);
        setNewText(pages.map(({ pageNum }) => pageNum));
      }
    };
    // The page is only without text a little longer: the next one that is read asks again.
    fetchAll().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdf, client, data, resource.id]);

  return { newText, left: data?.left ?? 0 };
}
