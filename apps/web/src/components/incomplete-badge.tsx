import { Trans } from '@lingui/react/macro';

/** On a reply or a study aid that stops where the model reached its length limit. */
export function IncompleteBadge() {
  return (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-medium text-amber-900">
      <Trans comment="The tutor's text was cut off before its end">Incomplete</Trans>
    </span>
  );
}
