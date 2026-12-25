import { Trans } from '@lingui/react/macro';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AiPicker } from '../ai/ai-picker.tsx';
import { Button } from '../ui/button.tsx';

/** Which AI answers, and which of its models, before any page goes to it. */
export function TutorStep({
  hasTutor,
  opening,
  onBusy,
  onNext,
}: {
  hasTutor: boolean;
  opening: boolean;
  /** One is being set up. */
  onBusy: (isBusy: boolean) => void;
  onNext: () => void;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const busy = useCallback(
    (next: boolean) => {
      setIsBusy(next);
      onBusy(next);
    },
    [onBusy],
  );
  const goOn = useRef<HTMLButtonElement>(null);
  const canChoose = hasTutor && !isBusy;
  // What they pressed to sign in is gone, and the keyboard's place with it.
  useEffect(() => {
    if (isConnected && canChoose) goOn.current?.focus({ preventScroll: true });
  }, [isConnected, canChoose]);
  return (
    <>
      <h1>
        {canChoose ? (
          <Trans>Which AI should Fairuz use?</Trans>
        ) : (
          <Trans>Which AI do you already use?</Trans>
        )}
      </h1>
      <div className="mt-6">
        <AiPicker onBusy={busy} onConnected={() => setIsConnected(true)}>
          {canChoose ? (
            <Button
              ref={goOn}
              variant="primary"
              disabled={opening}
              focusableWhenDisabled
              onClick={onNext}
              className="mt-6"
            >
              <Trans>Continue</Trans>
            </Button>
          ) : null}
        </AiPicker>
      </div>
    </>
  );
}
