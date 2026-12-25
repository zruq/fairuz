import { CONTACT_ADDRESS, MAKER_ON_X } from '@fairuz/contracts';
import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { useRef } from 'react';
import { closeReport, useReport } from '../../state/report.ts';
import { DialogContent, DialogRoot } from '../ui/dialog.tsx';
import { Address, ReportForm } from './report-form.tsx';

/** To report a problem or suggest an idea. There is one, for all the places that lead to it. */
export function ReportDialog() {
  const { t } = useLingui();
  const report = useReport((s) => s.report);
  const opened = useReport((s) => s.opened);
  const words = useRef<HTMLTextAreaElement>(null);
  if (!report) return null;
  const isIdea = report.kind === 'idea';
  return (
    // A click beside it would take away what they wrote.
    <DialogRoot
      // Each one is over what is on the screen then.
      key={opened}
      open
      disablePointerDismissal
      onOpenChange={(open) => (open ? null : closeReport())}
    >
      <DialogContent
        initialFocus={words}
        title={isIdea ? t`Suggest an idea` : t`Report a problem`}
        description={
          <>
            <span className="block">
              <Trans comment="The tag holds an email address. Whatever is written goes there">
                Goes to <Address>{ph({ address: CONTACT_ADDRESS })}</Address>.
              </Trans>
            </span>
            {isIdea ? (
              <span className="mt-0.5 block">
                <Trans comment="“me” is the one person who makes Fairuz. X is the network that was Twitter, and the link is their name there">
                  Or write to me on X:{' '}
                  <a
                    href={MAKER_ON_X.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded underline underline-offset-2 hover:text-stone-950"
                  >
                    <Address>{ph({ name: MAKER_ON_X.handle })}</Address>
                  </a>
                </Trans>
              </span>
            ) : null}
          </>
        }
      >
        <ReportForm report={report} words={words} />
      </DialogContent>
    </DialogRoot>
  );
}
