import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { getReadyRpcClient, useProvidersData } from '../../state/use-workbench-data.ts';
import { DeleteDialog } from '../delete-with-contents.tsx';
import { Button } from '../ui/button.tsx';
import { TOOLS } from './provider-row.tsx';
import { SettingRow } from './settings-section.tsx';

/** All there is in Fairuz, and the apps that it installed. Then only Fairuz itself is left to remove. */
export function DeleteEverything() {
  const { t } = useLingui();
  const format = useFormatters();
  const [asks, setAsks] = useState(false);
  const [withTools, setWithTools] = useState(true);
  const { providers, hasLooked } = useProvidersData();
  const deletion = window.fairuz?.deletion;
  const tools = providers.flatMap(({ id, setup }) => (setup?.canUninstall ? TOOLS[id] : []));
  const { mutate, isPending, isSuccess, error, reset } = useMutation({
    meta: { suppressGlobalError: true },
    mutationFn: async () => {
      if (!deletion) return;
      // What the shell says is not for people.
      const nothingGone = t`Nothing was deleted. The disk may be full.`;
      await deletion.prepare().catch(() => Promise.reject(new Error(nothingGone)));
      // While there is still a Fairuz that can say what went wrong.
      if (withTools) await getReadyRpcClient().uninstallProviders();
      await deletion.deleteEverything().catch(() => Promise.reject(new Error('')));
    },
  });
  if (!deletion) return null;
  // Until the window is gone.
  const isUnderWay = isPending || isSuccess;
  return (
    <SettingRow
      label={<Trans comment="A setting: deletes all there is in Fairuz">Delete everything</Trans>}
      hint={<Trans>All you have in Fairuz, and the AI apps that it installed.</Trans>}
    >
      <Button variant="danger-soft" onClick={() => setAsks(true)}>
        <Trans>Delete…</Trans>
      </Button>
      {asks ? (
        <DeleteDialog
          title={t`Delete everything?`}
          description={[
            t`Permanently deletes all your projects, with their files, notes and chats.`,
            t`Your original files on this computer are kept.`,
            t`Backups that you saved stay where they are, and your AI keeps its own copies of the chats.`,
            t`Then Fairuz closes.`,
          ]}
          // Until it is known which apps can go too, unless that can't be found out.
          isReady={hasLooked}
          isPending={isUnderWay}
          error={error}
          confirm={<Trans>Delete everything</Trans>}
          onConfirm={() => mutate()}
          onClose={() => {
            setAsks(false);
            setWithTools(true);
            reset();
          }}
        >
          {tools.length > 0 ? (
            <label className="mb-2 flex w-fit cursor-pointer items-center gap-2 text-xs text-stone-700">
              <input
                type="checkbox"
                checked={withTools}
                disabled={isUnderWay}
                onChange={(e) => setWithTools(e.target.checked)}
                className="fairuz-checkbox"
              />
              <Trans comment="apps are AI apps that Fairuz installed, e.g. “Codex and Claude Code”">
                Uninstall {ph({ apps: format.list(tools) })} too
              </Trans>
            </label>
          ) : null}
        </DeleteDialog>
      ) : null}
    </SettingRow>
  );
}
