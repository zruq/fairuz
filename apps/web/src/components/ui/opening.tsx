import { useLingui } from '@lingui/react/macro';
import { useHoldsPage } from '../held-page.tsx';

/**
 * In place of what is being loaded. The page it is on waits for that, so this is only seen where it
 * takes very long, or in a small part of a page.
 */
export function Opening() {
  const { t } = useLingui();
  useHoldsPage(true);
  return <span className="fairuz-late">{t({ message: 'Opening…', context: 'loading' })}</span>;
}
