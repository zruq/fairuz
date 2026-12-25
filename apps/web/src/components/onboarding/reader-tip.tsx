import { Trans, useLingui } from '@lingui/react/macro';
import { useCallback, useEffect, useState } from 'react';
import { useSettingsData, useUpdateSettingsMutation } from '../../state/use-workbench-data.ts';
import { CloseIcon, TextCursorIcon } from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';

/** What the reader is for, once, on the first PDF a learner opens. */
export function ReaderTip({
  followed,
  inText = false,
}: {
  /** The learner has just done it. */
  followed: boolean;
  /** In a text that fits the window, where no box can be drawn. */
  inText?: boolean;
}) {
  const { t } = useLingui();
  const { settings } = useSettingsData();
  const { mutate } = useUpdateSettingsMutation();
  // Gone at once, and for this visit even when that can't be saved.
  const [closed, setClosed] = useState(false);
  const shown = settings.onboarding === 'reader_tip' && !closed;
  const close = useCallback(() => {
    setClosed(true);
    mutate({ onboarding: 'done' });
  }, [mutate]);
  useEffect(() => {
    if (shown && followed) close();
  }, [shown, followed, close]);

  if (!shown || followed) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <p className="fairuz-message pointer-events-auto gap-2.5">
        <TextCursorIcon size={16} className="shrink-0" />
        {inText ? (
          <Trans>Select anything you don’t follow.</Trans>
        ) : (
          <Trans>Select anything you don’t follow, or draw a box around it.</Trans>
        )}
        <Button
          variant="ghost"
          icon={<CloseIcon size={12} />}
          aria-label={t`Dismiss`}
          onClick={close}
        />
      </p>
    </div>
  );
}
