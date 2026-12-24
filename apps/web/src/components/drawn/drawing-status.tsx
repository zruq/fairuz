import { ph } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { type TutorDrawing, wordsOfDrawing } from '@fairuz/contracts';

/** Read out by screen readers when the tutor shows something that it drew. */
export function DrawingStatus({ drawing }: { drawing: TutorDrawing | null }) {
  const words = drawing ? wordsOfDrawing(drawing).join(', ') : '';
  return (
    <p role="status" className="sr-only">
      {!drawing ? null : words ? (
        <Trans comment="Read out by screen readers when the tutor drew on a page. {words} are its labels, or the words it drew on">
          Fairuz drew on this page: {ph({ words })}
        </Trans>
      ) : (
        <Trans comment="Read out by screen readers when the tutor drew on a page">
          Fairuz drew on this page
        </Trans>
      )}
    </p>
  );
}
