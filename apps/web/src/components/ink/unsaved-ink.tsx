import { Trans } from '@lingui/react/macro';

/** Says that what was drawn is not saved yet. It is tried again by itself, so there is no button. */
export function UnsavedInk({ shown }: { shown: boolean }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-4"
    >
      {shown ? (
        <p className="fairuz-message py-1.5 pe-3.5">
          <Trans>Your drawing isn’t saved yet. Fairuz tries again.</Trans>
        </p>
      ) : null}
    </div>
  );
}
