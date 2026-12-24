import type { ModelList } from './types.ts';

const FRESH_MS = 5 * 60_000;

/**
 * The models a CLI last listed. Every list is kept here, whether the window, a helper or a chat
 * asked for it, so another default, which the window names on the model button, and other models are always told to it.
 */
export class ListedModels {
  private list: ModelList | null = null;
  private keptAt = 0;
  private readonly onChanged: (() => void) | undefined;

  constructor(onChanged?: () => void) {
    this.onChanged = onChanged;
  }

  get last(): ModelList | null {
    return this.list;
  }

  /** The last list, unless it is time to ask the CLI again. */
  get fresh(): ModelList | null {
    return Date.now() - this.keptAt < FRESH_MS ? this.list : null;
  }

  keep(list: ModelList): ModelList {
    const before = signatureOf(this.list);
    this.list = list;
    this.keptAt = Date.now();
    if (signatureOf(list) !== before) this.onChanged?.();
    return list;
  }
}

const signatureOf = (list: ModelList | null): string =>
  JSON.stringify([list?.defaultModelId ?? null, ...(list?.models ?? []).map(({ id }) => id)]);
