import { type ModelEffort, ModelEffortSchema, type ProviderModelOption } from '@fairuz/contracts';

/**
 * The effort fields of a model option, from what a CLI reports. Levels that could not be sent back
 * safely are dropped, and a model with no usable level gets no fields at all.
 */
export function parseModelEfforts(
  levels: readonly unknown[] | null | undefined,
  defaultLevel?: unknown,
): Pick<ProviderModelOption, 'efforts' | 'defaultEffort'> {
  const efforts = [...new Set(levels ?? [])].filter(
    (level): level is ModelEffort => ModelEffortSchema.safeParse(level).success,
  );
  if (efforts.length === 0) return {};
  const defaultEffort = efforts.find((level) => level === defaultLevel);
  return { efforts, ...(defaultEffort ? { defaultEffort } : {}) };
}
