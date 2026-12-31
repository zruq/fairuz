import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useRef } from 'react';
import { addressesIn } from '../../lib/file-intake.ts';

/** A link on its way in, and whether what was typed turned out to be none. */
export interface LinkDraft {
  text: string;
  isWrong: boolean;
}

/** Pasting a link adds it at once; one that is typed is added with Enter, or with the rest. */
export function LinkField({
  draft,
  disabled,
  onChange,
  onLinks,
  onGiveUp,
}: {
  draft: LinkDraft;
  disabled: boolean;
  onChange: (draft: LinkDraft) => void;
  onLinks: (addresses: string[]) => void;
  onGiveUp: () => void;
}) {
  const { t } = useLingui();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const { text, isWrong } = draft;
  return (
    <input
      ref={field}
      type="text"
      inputMode="url"
      // An address reads from the left; what the field asks for, in the learner's language.
      dir={text ? 'ltr' : undefined}
      autoComplete="off"
      spellCheck={false}
      aria-label={t`Link to a web page`}
      aria-invalid={isWrong || undefined}
      aria-describedby={isWrong ? WRONG_LINK : undefined}
      placeholder={t`Paste a link to a web page`}
      value={text}
      disabled={disabled}
      onChange={(e) => onChange({ text: e.target.value, isWrong: false })}
      onPaste={(e) => {
        const addresses = addressesIn(e.clipboardData.getData('text'));
        if (text || addresses.length === 0) return;
        e.preventDefault();
        onLinks(addresses);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          // The window stays open.
          e.stopPropagation();
          onGiveUp();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (!text.trim()) return;
          const addresses = addressesIn(text);
          if (addresses.length > 0) onLinks(addresses);
          else onChange({ text, isWrong: true });
        }
      }}
      className="add-field add-link"
    />
  );
}

const WRONG_LINK = 'add-files-wrong-link';

export function WrongLink() {
  return (
    <p id={WRONG_LINK} role="alert" className="add-about is-wrong">
      <Trans>This isn’t a link to a web page.</Trans>
    </p>
  );
}
