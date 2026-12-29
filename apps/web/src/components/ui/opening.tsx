import { useLingui } from '@lingui/react/macro';

/** In place of what is being loaded. Most of it is there before anybody could read this. */
export function Opening() {
  const { t } = useLingui();
  return <span className="fairuz-late">{t({ message: 'Opening…', context: 'loading' })}</span>;
}
