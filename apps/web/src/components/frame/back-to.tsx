import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { isolate } from '../../lib/isolate.ts';
import { Button } from '../ui/button.tsx';
import { ChevronLeftIcon } from '../ui/icons.tsx';

/** At the end of the strip of a page outside of a project: the way back to where they were. */
export function BackTo({ place, onClick }: { place: string; onClick: () => void }) {
  const { t } = useLingui();
  return (
    <Button variant="ghost" icon={<ChevronLeftIcon size={13} />} onClick={onClick}>
      <bdi className="fairuz-title-line">
        {t({
          message: `Back to ${ph({ place: isolate(place) })}`,
          comment:
            'Button; place is the name of a project, “Projects”, or a page such as “Calendar”',
        })}
      </bdi>
    </Button>
  );
}
