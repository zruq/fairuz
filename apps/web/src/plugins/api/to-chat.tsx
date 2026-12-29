import type { ToChatProps } from 'fairuz/next';
import { useState } from 'react';
import { ToChatButton } from '../../components/chat/to-chat.tsx';

/** What a plugin puts in a message box, with the button that everything else has for it. */
export function ToChat({ tutor, what, ...props }: ToChatProps) {
  const [isBusy, setIsBusy] = useState(false);
  return (
    <ToChatButton
      {...props}
      busy={isBusy}
      onClick={() => {
        if (isBusy) return;
        setIsBusy(true);
        void (async () => {
          const made = typeof what === 'function' ? await what() : what;
          if (made !== null) await tutor.sendToChat(made);
        })().finally(() => setIsBusy(false));
      }}
    />
  );
}
