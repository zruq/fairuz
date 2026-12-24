import { type ComponentProps, useLayoutEffect, useRef } from 'react';

interface FloatingProps extends ComponentProps<'span'> {
  /** The `anchor-name` of what it stands under, or over when there is no room below. */
  anchor: string;
}

/**
 * A sheet beside an anchor, over everything else. It stays where it is in the document, so that it
 * belongs to the editor, the dialog and the focus around it, and no scroll box cuts it off.
 */
export function Floating({ anchor, className, style, ...props }: FloatingProps) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const sheet = ref.current;
    sheet?.showPopover?.();
    return () => sheet?.hidePopover?.();
  }, []);
  return (
    <span
      ref={ref}
      popover="manual"
      style={{ ...style, positionAnchor: anchor }}
      className={`formula-floating fairuz-sheet ${className ?? ''}`}
      {...props}
    />
  );
}
