import { z } from 'zod';

const MOST_SHOWN = 15;

/** What is wrong with what a tool was sent, for a model to put right: all of it at once, in lines. */
export function inputProblem({ issues }: Pick<z.ZodError, 'issues'>): string {
  const more = issues.length - MOST_SHOWN;
  return [
    'The input is not right.',
    z.prettifyError({ issues: issues.slice(0, MOST_SHOWN) } as z.ZodError),
    ...(more > 0 ? [`… and ${more} more like these.`] : []),
  ].join('\n');
}
