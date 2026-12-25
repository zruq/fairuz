import { useLingui } from '@lingui/react/macro';
import { Ink, InkStroke } from '../artifacts/quiz/ink.tsx';

/** The tutor's tick on what is done. */
export function DoneInk({ className }: { className: string }) {
  const { t } = useLingui();
  return (
    <span className={className}>
      <Ink
        viewBox="0 0 44 38"
        label={t({ message: 'Done', context: 'study plan item' })}
        className="block w-full overflow-visible"
      >
        <InkStroke d="M4 21 C 8 25, 11 29, 14 33 C 19 21, 27 10, 40 3" width={4} draw={false} />
      </Ink>
    </span>
  );
}
