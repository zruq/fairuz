import { RememberedLineSchema } from '@fairuz/contracts';
import type { RememberKnownProps } from 'fairuz/next';

type Known = RememberKnownProps['known'][number];

/**
 * Those of `known` that one line of the learner's note holds together, by their names; the others
 * are offered after that. `lineOf` writes the line.
 */
export function thatFit(
  known: readonly Known[],
  lineOf: (names: readonly string[]) => string,
): { ids: string[]; names: string[] } {
  let names: string[] = [];
  const ids: string[] = [];
  for (const { id, name } of known) {
    // The same subject can be needed twice.
    const next = names.includes(name) ? names : [...names, name];
    if (!RememberedLineSchema.safeParse(lineOf(next)).success) continue;
    names = next;
    ids.push(id);
  }
  return { ids, names };
}
