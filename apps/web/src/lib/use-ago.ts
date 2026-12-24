import { useLingui } from '@lingui/react/macro';
import { dayOf, daysBetween } from '@fairuz/contracts';
import { useFormatters } from '../i18n/format.ts';

/** "5 minutes ago", "2 hours ago", "yesterday", then the date. `today` is the learner's day. */
export function useAgo(): (at: string, seen: { now: number; today: string }) => string {
  const { t } = useLingui();
  const format = useFormatters();
  return (at, { now, today }) => {
    const date = new Date(at);
    const minutes = Math.floor((now - date.getTime()) / 60_000);
    if (minutes < 1) return t`Just now`;
    if (minutes < 60) return format.relative(-minutes, 'minute');
    const days = daysBetween(dayOf(date), today);
    if (days <= 0) return format.relative(-Math.floor(minutes / 60), 'hour');
    if (days < 7) return format.relative(-days, 'day', { numeric: 'auto' });
    const sameYear = dayOf(date).slice(0, 4) === today.slice(0, 4);
    return format.date(date, {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  };
}
