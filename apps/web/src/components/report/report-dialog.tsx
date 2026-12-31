import { CONTACT_ADDRESS, MAKER_ON_X } from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { closeReport, useReport } from '../../state/report.ts';
import { DialogContent, DialogRoot } from '../ui/dialog.tsx';
import { CheckIcon } from '../ui/icons.tsx';
import { Message } from '../ui/message.tsx';
import './report.css';
import { Address, ReportForm } from './report-form.tsx';

/** To report a problem or suggest an idea. There is one, for all the places that lead to it. */
export function ReportDialog() {
  const { t } = useLingui();
  const report = useReport((s) => s.report);
  const opened = useReport((s) => s.opened);
  const words = useRef<HTMLTextAreaElement>(null);
  if (!report) return <SentMessage />;
  const isIdea = report.kind === 'idea';
  const title = isIdea ? t`Suggest an idea` : t`Report a problem`;
  return (
    // A click beside it would take away what they wrote.
    <DialogRoot
      // Each one is over what is on the screen then.
      key={opened}
      open
      disablePointerDismissal
      onOpenChange={(open) => (open ? null : closeReport())}
    >
      <DialogContent initialFocus={words} title={title} flush>
        <div className="report-cover fairuz-on-ink">
          <p aria-hidden>{title}</p>
          <div>
            <span>
              <Trans comment="The tag holds an email address. Whatever is written goes there">
                Goes to <Address>{ph({ address: CONTACT_ADDRESS })}</Address>.
              </Trans>
            </span>
            {isIdea ? (
              <span>
                <Trans comment="“me” is the one person who makes Fairuz. X is the network that was Twitter, and the link is their name there">
                  Or write to me on X:{' '}
                  <a href={MAKER_ON_X.url} target="_blank" rel="noopener noreferrer">
                    <Address>{ph({ name: MAKER_ON_X.handle })}</Address>
                  </a>
                </Trans>
              </span>
            ) : null}
          </div>
        </div>
        <ReportForm report={report} words={words} />
      </DialogContent>
    </DialogRoot>
  );
}

const SAID_MS = 5_000;

/** In place of the window it was written in, and gone again by itself. */
function SentMessage() {
  const isSent = useReport((s) => s.isSent);
  useEffect(() => {
    if (!isSent) return;
    const timer = setTimeout(() => useReport.setState({ isSent: false }), SAID_MS);
    return () => clearTimeout(timer);
  }, [isSent]);
  return createPortal(
    <div role="status" className="fairuz-message-place fixed bottom-5 z-[70]">
      {isSent ? (
        <Message sign={<CheckIcon size={16} />} isDone>
          <Trans>Sent. Thank you.</Trans>
        </Message>
      ) : null}
    </div>,
    // Over the cover of a server that stopped, as the window was.
    document.querySelector('dialog[open]') ?? document.body,
  );
}
