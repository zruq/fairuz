import { Trans, useLingui } from '@lingui/react/macro';
import type { PermissionRequest } from '@fairuz/contracts';
import { providerShortName } from '../lib/provider-names.ts';
import { describeServerMessage } from '../lib/server-messages.ts';
import { Button } from './ui/button.tsx';
import { DialogContent, DialogFooter, DialogRoot } from './ui/dialog.tsx';

interface ApprovalDialogProps {
  request: PermissionRequest | null;
  /** The chat whose reply asked, when known: several chats can be replying at once. */
  chatTitle?: string;
  submitting: boolean;
  onDecide: (decision: 'allow_once' | 'deny', optionId?: string) => void;
}

export function ApprovalDialog({ request, chatTitle, submitting, onDecide }: ApprovalDialogProps) {
  const { t } = useLingui();
  if (!request) return null;

  const allowOpt = request.options.find((o) => o.kind === 'allow_once');
  const denyOpt = request.options.find((o) => o.kind === 'deny');
  const providerName = providerShortName(request.providerId);

  return (
    <DialogRoot
      open={Boolean(request)}
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onDecide('deny', denyOpt?.optionId);
        }
      }}
    >
      <DialogContent
        title={t`Approve action`}
        description={
          chatTitle
            ? t({
                message: `${providerName} wants to run a tool in “${chatTitle}”.`,
                comment:
                  'providerName is an AI provider name such as “Claude”; chatTitle is the title of a chat',
              })
            : t({
                message: `${providerName} wants to run a tool.`,
                comment: 'providerName is an AI provider name such as “Claude”',
              })
        }
      >
        <div className="space-y-3 text-xs">
          {request.outsideWorkspace ? (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-red-900">
              <Trans>
                <strong>Outside project workspace:</strong> Files are untrusted input. Only allow if
                you explicitly expect this action.
              </Trans>
            </div>
          ) : null}

          <div className="space-y-1.5 rounded-lg bg-stone-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs font-semibold text-stone-600">
                <Trans context="permission request">Tool</Trans>
              </span>
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-2xs" dir="ltr">
                {request.toolName}
              </code>
            </div>
            <p className="text-stone-800">
              {request.summaryMessage
                ? describeServerMessage(request.summaryMessage)
                : request.summary}
            </p>
            {request.targetPath ? (
              <div className="pt-1">
                <div className="text-2xs font-semibold text-stone-600">
                  <Trans>Target path</Trans>
                </div>
                <code
                  className="mt-0.5 block break-all rounded bg-white px-2 py-1 font-mono text-2xs text-stone-900"
                  dir="ltr"
                >
                  {request.targetPath}
                </code>
              </div>
            ) : null}
            {request.command ? (
              <div className="pt-1">
                <div className="text-2xs font-semibold text-stone-600">
                  <Trans context="permission request">Command</Trans>
                </div>
                <code
                  className="mt-0.5 block break-all rounded bg-white px-2 py-1 font-mono text-2xs text-stone-900"
                  dir="ltr"
                >
                  {request.command}
                </code>
              </div>
            ) : null}
          </div>

          {!allowOpt ? (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              <Trans>
                No one-time approval option was offered. Fairuz blocks persistent permissions.
              </Trans>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => onDecide('deny', denyOpt?.optionId)}
            >
              {t({ message: 'Deny', context: 'permission request' })}
            </Button>
            {allowOpt ? (
              <Button
                variant="primary"
                disabled={submitting}
                onClick={() => onDecide('allow_once', allowOpt.optionId)}
              >
                {t({ message: 'Allow once', context: 'permission request' })}
              </Button>
            ) : null}
          </DialogFooter>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}
