export type BaseUiClassName<TState> = string | ((state: TState) => string | undefined) | undefined;

export function mergeBaseUiClassName<TState>(
  base: string,
  extra: BaseUiClassName<TState>,
): string | ((state: TState) => string) {
  if (typeof extra === 'function') {
    return (state: TState) => {
      const resolved = extra(state);
      return resolved ? `${base} ${resolved}` : base;
    };
  }
  return extra ? `${base} ${extra}` : base;
}
