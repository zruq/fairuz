import type { Project } from '@fairuz/contracts';
import { useState } from 'react';
import { usePagePreviewUrlBuilder } from '../../state/use-workbench-data.ts';
import { ShelfIcon } from '../ui/icons.tsx';

/** The first page of the file that was read last in a project, as small as an icon. */
export function ProjectCover({ project }: { project: Project }) {
  const [isMissing, setMissing] = useState(false);
  const pdfId = project.activity?.lastPdf?.id ?? null;
  const urlOf = usePagePreviewUrlBuilder();
  const url = pdfId && !isMissing ? urlOf(pdfId, 1) : null;
  return (
    <span className="side-cover">
      {url ? (
        <img src={url} alt="" draggable={false} onError={() => setMissing(true)} />
      ) : (
        <ShelfIcon size={15} />
      )}
    </span>
  );
}
