/**
 * What `fairuz.d.ts` says that one of its modules has, apart from types, which are gone once a plugin
 * runs. `text` is that file.
 */
export const apiNames = (text: string, module: Module): string[] =>
  exported(text, module, 'function|const');

/** Its types, to tell one from a name that there is not. */
export const apiTypes = (text: string, module: Module): string[] =>
  exported(text, module, 'interface|type');

export const API_MODULES = ['fairuz', 'fairuz/next', 'fairuz/app'] as const;
type Module = (typeof API_MODULES)[number];

function exported(text: string, module: Module, what: string): string[] {
  const [, rest = ''] = text.split(new RegExp(`^declare module '${module}' \\{$`, 'm'));
  const [body = ''] = rest.split(/^\}$/m);
  const names = body.matchAll(new RegExp(`^ {2}export (?:${what}) (\\w+)`, 'gm'));
  return [...names].map(([, name]) => name!);
}
