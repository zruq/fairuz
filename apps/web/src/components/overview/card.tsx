import { Trans } from '@lingui/react/macro';
import type { ReactNode } from 'react';
import { Button } from '../ui/button.tsx';

export function Card({
  title,
  count,
  onAll,
  end,
  className = '',
  children,
}: {
  title: ReactNode;
  count?: number;
  /** Goes to the section with all of them. */
  onAll?: (() => void) | undefined;
  /** At the end of the line of the title. */
  end?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`ov-card ${className}`}>
      <header>
        <h2>{title}</h2>
        {count === undefined ? null : <span className="ov-count">{count}</span>}
        <div>
          {end}
          {onAll ? (
            <Button variant="ghost" onClick={onAll}>
              <Trans comment="Goes from the first few of a list to all of them">Show all</Trans>
            </Button>
          ) : null}
        </div>
      </header>
      {children}
    </section>
  );
}
