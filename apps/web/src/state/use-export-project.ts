import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { useExportMarkdownMutation } from './use-workbench-data.ts';

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Saves a project as Markdown in the data folder, else as a download. `said` is where it went. */
export function useExportProject(projectId: string | undefined) {
  const { t } = useLingui();
  const [said, setSaid] = useState<string | null>(null);
  const { mutateAsync, isPending } = useExportMarkdownMutation();
  return {
    said,
    isPending,
    run: async () => {
      if (!projectId) return;
      setSaid(null);
      const result = await mutateAsync({ projectId, writeToDisk: true });
      if (result.filePath) {
        const folder = 'exports/';
        setSaid(
          t({
            message: `Saved export to ${folder}`,
            comment: 'folder is the name of a folder in the data directory',
          }),
        );
      } else {
        download('fairuz-export.md', result.markdown);
        setSaid(t`Downloaded .md export`);
      }
    },
  };
}
