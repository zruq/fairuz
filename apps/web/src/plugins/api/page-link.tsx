import type { PageLinkProps } from 'fairuz';
import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { citationLink, hasOwnText } from '@fairuz/contracts';
import { useQuery } from '@tanstack/react-query';
import { nameOfPage } from '../../lib/page-names.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { usePdfPageLabels, useResourcesData, useRpcReady } from '../../state/use-workbench-data.ts';
import { findFile, knownFile, openFile } from './going.ts';

/** The same in Markdown. The page counts as in the file; who shows it says its printed number. */
export const pageLinkMarkdown = (fileId: string, page: number): string =>
  citationLink(`p. ${page}`, fileId, page);

/** What leads back to a page, for plugins. A plugin keeps the id of a file and nothing else. */
export function PageLink({
  fileId,
  page,
  passage,
  isCurrent = false,
  className = '',
}: PageLinkProps) {
  const { t } = useLingui();
  const ready = useRpcReady();
  const { data: projectId = null } = useQuery({
    queryKey: queryKeys.projectOfFile(fileId),
    queryFn: async () => (await findFile(fileId))?.projectId ?? null,
    // At once where it can be, so that nothing around it moves a moment later.
    initialData: () => knownFile(fileId)?.projectId,
    enabled: ready,
    // It never changes. That the file is gone is seen in the list of its project.
    staleTime: Infinity,
    meta: { suppressGlobalError: true },
  });
  const { resources } = useResourcesData(projectId ?? undefined);
  const labels = usePdfPageLabels(projectId ?? '', fileId);
  const file = resources.find(({ id }) => id === fileId);
  if (!file) return null;
  const made = hasOwnText(file.kind) ? file.pageCount : undefined;
  return (
    <button
      type="button"
      title={file.title}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={() => openFile(fileId, page, passage)}
      className={`fairuz-citation-btn mx-0! aria-[current]:bg-chosen ${className}`}
    >
      {t({
        message: `p. ${ph({ page: nameOfPage(labels ?? [], page, made) })}`,
        comment: 'Short page reference on a citation button',
      })}
    </button>
  );
}
