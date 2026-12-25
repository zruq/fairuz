import {
  CONTACT_ADDRESS,
  hasSomething,
  type Report,
  REPORT_EMAIL,
  REPORT_MAX,
} from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type FormEvent, type ReactNode, type RefObject, useEffect, useId, useState } from 'react';
import {
  changeReport,
  closeReport,
  type OpenReport,
  sendReport,
  useReport,
} from '../../state/report.ts';
import { Button } from '../ui/button.tsx';
import { DialogFooter } from '../ui/dialog.tsx';

const COPIED_MS = 1_500;
const LABEL = 'mb-1.5 block text-xs font-medium text-stone-700';

/** An address or a name on a network, which is read from left to right in every language. */
export function Address({ children }: { children: ReactNode }) {
  return (
    <bdi dir="ltr" className="whitespace-nowrap">
      {children}
    </bdi>
  );
}

/** What goes out is what is on the screen here when they press Send. */
export function ReportForm({
  report,
  words,
}: {
  report: OpenReport;
  words: RefObject<HTMLTextAreaElement | null>;
}) {
  const { t } = useLingui();
  const { kind, text, email, details, picture, hasPicture, mayBeEmpty } = report;
  const isIdea = kind === 'idea';
  const [hasFailed, setHasFailed] = useState(false);
  const isSending = useReport((s) => s.isSending);
  const isSent = useReport((s) => s.isSent);
  const [isEmailWrong, setIsEmailWrong] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const ids = { email: useId(), picture: useId() };

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  if (isSent)
    return (
      <>
        <p role="status" className="text-sm text-stone-800">
          <Trans>Sent. Thank you.</Trans>
        </p>
        <DialogFooter>
          <Button autoFocus onClick={closeReport}>
            <Trans>Done</Trans>
          </Button>
        </DialogFooter>
      </>
    );

  const written: Report = {
    kind,
    text: text.trim(),
    ...(email.trim() ? { email: email.trim() } : {}),
    ...(details.trim() ? { details: details.trim() } : {}),
    ...(hasPicture && picture ? { picture } : {}),
  };
  const canSend = mayBeEmpty ? hasSomething(written) : written.text !== '';

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSend || isSending) return;
    if (written.email && !REPORT_EMAIL.test(written.email)) {
      setIsEmailWrong(true);
      document.getElementById(ids.email)?.focus();
      return;
    }
    setHasFailed(!(await sendReport(written)));
  };

  // The address goes first, for when it is pasted with this window closed.
  const copy = async () => {
    const parts = [CONTACT_ADDRESS, written.text, written.details];
    await navigator.clipboard.writeText(parts.filter(Boolean).join('\n\n'));
    setIsCopied(true);
  };

  return (
    <form noValidate onSubmit={(e) => void send(e)}>
      {/* In a low window this part scrolls, and what is under it stays in reach. The scrollbar is in
          the margin of the window, so the fields still end where the buttons do. */}
      <div
        className={`-mx-5 space-y-4 overflow-y-auto ps-5 pe-2.5 pb-1 [scrollbar-gutter:stable] ${
          hasFailed ? 'max-h-[calc(100dvh-16rem)]' : 'max-h-[calc(100dvh-11.5rem)]'
        }`}
      >
        <label className="block">
          <span className={LABEL}>
            {isIdea ? (
              <Trans>What would make Fairuz better?</Trans>
            ) : (
              <Trans>What did you do, and what happened?</Trans>
            )}
          </span>
          <textarea
            dir="auto"
            ref={words}
            value={text}
            readOnly={isSending}
            maxLength={REPORT_MAX.text}
            onChange={(e) => changeReport({ text: e.target.value })}
            className="fairuz-field block field-sizing-content max-h-52 min-h-23 w-full resize-none"
          />
        </label>
        <div>
          <label htmlFor={ids.email} className={LABEL}>
            <Trans>Email address, if you want an answer</Trans>
          </label>
          <input
            id={ids.email}
            type="email"
            dir="ltr"
            value={email}
            readOnly={isSending}
            maxLength={REPORT_MAX.email}
            aria-invalid={isEmailWrong || undefined}
            aria-describedby={isEmailWrong ? `${ids.email}-wrong` : undefined}
            onChange={(e) => {
              changeReport({ email: e.target.value });
              setIsEmailWrong(false);
            }}
            className="fairuz-field block w-full"
          />
          {isEmailWrong ? (
            <p id={`${ids.email}-wrong`} role="alert" className="mt-1 text-xs text-red-700">
              <Trans>This isn’t a whole email address.</Trans>
            </p>
          ) : null}
        </div>
        {picture ? (
          <div>
            <label
              htmlFor={ids.picture}
              className="flex w-fit cursor-pointer items-center gap-2 text-xs text-stone-800"
            >
              <input
                id={ids.picture}
                type="checkbox"
                checked={hasPicture}
                disabled={isSending}
                onChange={(e) => changeReport({ hasPicture: e.target.checked })}
                className="fairuz-checkbox"
              />
              <Trans>Add a picture of the window</Trans>
            </label>
            {hasPicture ? (
              <img
                src={`data:image/jpeg;base64,${picture}`}
                alt={t`The picture that goes along`}
                className="mt-2 block w-full rounded-lg border border-stone-200"
              />
            ) : null}
          </div>
        ) : null}
        {isIdea ? null : (
          <details open={report.showsDetails} className="text-xs text-stone-800">
            <summary className="w-fit cursor-pointer select-none">
              <Trans>Also sent: version, system, AI, plugins and the last errors</Trans>
            </summary>
            {/* The space around the text is outside of what scrolls, so no line is cut by it. */}
            <div dir="ltr" className="fairuz-field mt-2 pe-1">
              <textarea
                aria-label={t`Version, system, AI, plugins and the last errors`}
                value={details}
                readOnly={isSending}
                spellCheck={false}
                maxLength={REPORT_MAX.details}
                onChange={(e) => changeReport({ details: e.target.value })}
                className="block field-sizing-content max-h-40 min-h-16 w-full resize-none bg-transparent font-mono text-2xs outline-none"
              />
            </div>
            <p className="mt-1.5 text-stone-600">
              <Trans>You can change or delete any of this.</Trans>
            </p>
          </details>
        )}
      </div>
      {hasFailed ? (
        <p role="alert" className="mt-3 text-xs text-pretty text-red-700">
          <Trans comment="The tag holds an email address">
            Couldn’t send it. Check your internet connection and try again, or copy it and send it
            to <Address>{ph({ address: CONTACT_ADDRESS })}</Address>.
          </Trans>
          {written.picture ? (
            <>
              {' '}
              <Trans>The picture isn’t copied.</Trans>
            </>
          ) : null}
        </p>
      ) : null}
      <DialogFooter>
        {hasFailed ? (
          <Button className="me-auto" onClick={() => void copy()}>
            {isCopied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
          </Button>
        ) : null}
        <Button variant="ghost" disabled={isSending} focusableWhenDisabled onClick={closeReport}>
          <Trans>Cancel</Trans>
        </Button>
        <Button
          type="submit"
          variant="primary"
          busy={isSending}
          disabled={!canSend || isSending}
          focusableWhenDisabled
        >
          {isSending ? (
            <Trans>Sending…</Trans>
          ) : hasFailed ? (
            <Trans>Try again</Trans>
          ) : (
            <Trans>Send</Trans>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
