import { Trans } from '@lingui/react/macro';
import { PenIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';

/** Says that what was drawn is not saved yet. It is tried again by itself, so there is no button. */
export function UnsavedInk({ shown }: { shown: boolean }) {
  return (
    <div role="status" className="fairuz-message-place absolute top-3 z-30">
      {shown ? (
        <Message sign={<PenIcon size={16} />}>
          <Trans>Your drawing isn’t saved yet. Fairuz tries again.</Trans>
        </Message>
      ) : null}
    </div>
  );
}
