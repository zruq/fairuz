import { Trans, useLingui } from '@lingui/react/macro';
import { useId, useState } from 'react';
import { addressesIn } from '../../lib/file-intake.ts';
import { GlobeIcon } from '../ui/icons.tsx';

/** Pasting a link adds it at once; one that is typed is added with Enter, or with the rest. */
export function LinkField({
  typed,
  disabled,
  onType,
  onLinks,
}: {
  typed: string;
  disabled: boolean;
  onType: (text: string) => void;
  onLinks: (addresses: string[]) => void;
}) {
  const { t } = useLingui();
  const [wrong, setWrong] = useState(false);
  const errorId = useId();
  return (
    <div className="space-y-1">
      <div className="relative">
        <GlobeIcon
          size={14}
          className="pointer-events-none absolute inset-y-0 start-2.5 my-auto text-stone-500"
        />
        <input
          type="text"
          inputMode="url"
          // An address reads from the left; what the field asks for, in the learner's language.
          dir={typed ? 'ltr' : undefined}
          autoComplete="off"
          spellCheck={false}
          aria-label={t`Link to a web page`}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? errorId : undefined}
          placeholder={t`Paste a link to a web page`}
          value={typed}
          disabled={disabled}
          onChange={(e) => {
            setWrong(false);
            onType(e.target.value);
          }}
          onPaste={(e) => {
            const addresses = addressesIn(e.clipboardData.getData('text'));
            if (typed || addresses.length === 0) return;
            e.preventDefault();
            onLinks(addresses);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !typed.trim()) return;
            e.preventDefault();
            const addresses = addressesIn(typed);
            if (addresses.length > 0) onLinks(addresses);
            else setWrong(true);
          }}
          className="fairuz-field w-full ps-8"
        />
      </div>
      {wrong ? (
        <p id={errorId} role="alert" className="text-red-700">
          <Trans>This isn’t a link to a web page.</Trans>
        </p>
      ) : null}
    </div>
  );
}
