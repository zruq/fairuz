import { useLingui } from '@lingui/react/macro';
import { useRef, useState } from 'react';
import { isFindShortcut } from '../../../lib/shortcuts.ts';

/** What stands under a picture or a sketch, written in place. */
export function CaptionField({
  value,
  label,
  onChange,
  onBlur,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  const { t } = useLingui();
  // The note gives back what is typed a moment later. Without it until then, React would put the old
  // words into the field and the caret at the end.
  const [typed, setTyped] = useState<string | null>(null);
  const [given, setGiven] = useState(value);
  if (given !== value) {
    setGiven(value);
    setTyped(null);
  }
  const words = typed ?? value;
  const underRef = useRef<HTMLSpanElement | null>(null);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  // A long caption is seen in part, and in both the same one.
  const keepLevel = (from: HTMLElement | null, to: HTMLElement | null) => {
    if (from && to && from.scrollLeft !== to.scrollLeft) to.scrollLeft = from.scrollLeft;
  };
  return (
    <span className="grid min-w-0 flex-1 text-2xs *:col-start-1 *:row-start-1 *:min-w-0">
      {/* Its words once more, for a search to tint: what is in a field can't be (`lib/field-words.ts`). */}
      <span
        ref={underRef}
        data-under-field=""
        data-words=""
        aria-hidden
        dir="auto"
        onScroll={() => keepLevel(underRef.current, fieldRef.current)}
        className="pointer-events-none overflow-hidden whitespace-pre text-transparent select-none"
      >
        {words}
      </span>
      <input
        ref={fieldRef}
        dir="auto"
        value={words}
        onChange={(e) => {
          setTyped(e.target.value);
          onChange(e.target.value);
        }}
        onScroll={() => keepLevel(fieldRef.current, underRef.current)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (!isFindShortcut(e.nativeEvent)) e.stopPropagation();
        }}
        placeholder={t`Add a caption…`}
        aria-label={label}
        className="w-full bg-transparent text-stone-600 outline-none placeholder:text-stone-500"
      />
    </span>
  );
}
