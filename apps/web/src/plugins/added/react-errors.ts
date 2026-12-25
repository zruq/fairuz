/**
 * What React says in a finished app is only a number. These are the ones that a mistake in a view
 * leads to, in the words React has while one develops with it, for `errors.txt`. The numbers are
 * never given to another error.
 */
const TEXTS: Record<string, string> = {
  31: 'Objects are not valid as a React child (found: %s). If you meant to render a collection of children, use an array instead.',
  130: 'Element type is invalid: expected a string (for built-in components) or a class/function (for composite components) but got: %s. Is it exported where it is made, and imported by the same name?',
  185: 'Maximum update depth exceeded. This can happen when a component calls setState inside useEffect, but useEffect either doesn’t have a dependency array, or one of the dependencies changes on every render.',
  300: 'Rendered fewer hooks than expected. This may be caused by an accidental early return statement.',
  301: 'Too many re-renders. React limits the number of renders to prevent an infinite loop.',
  310: 'Rendered more hooks than during the previous render.',
  321: 'Invalid hook call. Hooks can only be called inside of the body of a function component.',
};

const SHORT = /Minified React error #(\d+); visit (\S+) for the full message[^\n]*/;

/** The same text with what React means. */
export const withReactErrors = (text: string): string =>
  text.replace(SHORT, (short, number: string, address: string) => {
    const [about = ''] = new URL(address).searchParams.getAll('args[]');
    return TEXTS[number]?.replace('%s', () => about) ?? short;
  });
