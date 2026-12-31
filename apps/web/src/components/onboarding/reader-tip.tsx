import { Trans } from '@lingui/react/macro';
import { useCallback, useEffect, useState } from 'react';
import { useSettingsData, useUpdateSettingsMutation } from '../../state/use-workbench-data.ts';
import { TextCursorIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';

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
    <div className="fairuz-message-place absolute bottom-4 z-30">
      <Message sign={<TextCursorIcon size={16} />} onDismiss={close}>
        {inText ? (
          <Trans>Select anything you don’t follow.</Trans>
        ) : (
          <Trans>Select anything you don’t follow, or draw a box around it.</Trans>
        )}
      </Message>
    </div>
  );
}
