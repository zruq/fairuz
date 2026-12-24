import type { ComponentProps } from 'react';
import { clickedLink, letSelect, pressLink } from '../../lib/text-link.ts';

/** Words of a text that lead somewhere. They break across lines like those around them. */
export function TextLink({
  onClick,
  onMouseDown,
  onKeyDown,
  className = 'fairuz-link',
  ...props
}: Omit<ComponentProps<'span'>, 'onClick'> & {
  /** Also for Enter, and not when somebody only selects its words. */
  onClick: () => void;
}) {
  return (
    <span
      tabIndex={0}
      {...props}
      role="link"
      onMouseDown={(event) => {
        onMouseDown?.(event);
        letSelect(event);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        pressLink(event);
      }}
      onClick={(event) => {
        if (clickedLink(event) === event.currentTarget) onClick();
      }}
      className={className}
    />
  );
}
