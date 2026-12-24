import { describe, expect, it } from 'vite-plus/test';
import { startupFailureMessage } from './startup-failure.ts';

class DatabaseStartupError extends Error {
  override readonly name = 'DatabaseStartupError';
  readonly reason: string;
  readonly params: { requiredBytes?: number; availableBytes?: number };
  readonly detail: string | undefined;
  constructor(
    reason: string,
    params: { requiredBytes?: number; availableBytes?: number } = {},
    detail?: string,
  ) {
    super(`database: ${reason}`);
    this.reason = reason;
    this.params = params;
    this.detail = detail;
  }
}

describe('startupFailureMessage', () => {
  it('has a code for each reason the database gives', () => {
    for (const [reason, code] of [
      ['too_new', 'startup_data_too_new'],
      ['unreadable', 'startup_data_unreadable'],
      ['busy', 'startup_data_busy'],
      ['not_writable', 'startup_data_not_writable'],
      ['migration_failed', 'startup_update_failed'],
    ] as const) {
      expect(startupFailureMessage(new DatabaseStartupError(reason, {}, 'raw'))).toMatchObject({
        code,
        params: {},
        detail: 'raw',
      });
    }
    expect(startupFailureMessage(new DatabaseStartupError('unreadable')).detail).toBe(
      'database: unreadable',
    );
  });

  it('turns disk space into megabytes, or none when it is not known', () => {
    const full = (params: ConstructorParameters<typeof DatabaseStartupError>[1]) =>
      startupFailureMessage(new DatabaseStartupError('disk_full', params));
    expect(full({ requiredBytes: 120_000_001, availableBytes: 9_999_999 })).toMatchObject({
      code: 'startup_disk_full',
      params: { requiredMb: 121, availableMb: 9 },
    });
    expect(full({}).params).toEqual({ requiredMb: null, availableMb: null });
    expect(
      startupFailureMessage({ name: 'DatabaseStartupError', reason: 'disk_full' }),
    ).toMatchObject({
      code: 'startup_disk_full',
      params: { requiredMb: null, availableMb: null },
    });
  });

  it('treats anything else as a general failure and keeps its text', () => {
    for (const err of [
      new Error('EACCES: /data'),
      new DatabaseStartupError('from_a_newer_server'),
      'odd',
    ]) {
      expect(startupFailureMessage(err)).toMatchObject({
        code: 'startup_failed',
        detail: err instanceof Error ? err.message : err,
      });
    }
  });
});
