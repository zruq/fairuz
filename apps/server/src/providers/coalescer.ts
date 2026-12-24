import type { ProviderEvent } from '@fairuz/contracts';

/**
 * Coalesces rapid `text.delta` provider events over a short flush window so
 * rich-text/LaTeX/Mermaid renderers do not re-layout 60x/sec, while preserving
 * strict ordering around non-delta events (`tool.call`, `permission.request`,
 * `turn.completed`, `turn.error`).
 */
export class StreamingDeltaCoalescer {
  private readonly flushIntervalMs: number;
  private readonly emit: (event: ProviderEvent) => void;
  private bufferedDelta: Extract<ProviderEvent, { kind: 'text.delta' }> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(emit: (event: ProviderEvent) => void, flushIntervalMs = 40) {
    this.emit = emit;
    this.flushIntervalMs = Math.max(0, flushIntervalMs);
  }

  push(event: ProviderEvent): void {
    if (event.kind === 'text.delta') {
      if (this.flushIntervalMs === 0) {
        this.emit(event);
        return;
      }

      if (
        this.bufferedDelta &&
        this.bufferedDelta.sessionId === event.sessionId &&
        this.bufferedDelta.turnId === event.turnId
      ) {
        this.bufferedDelta = {
          ...this.bufferedDelta,
          sequence: event.sequence,
          timestamp: event.timestamp,
          delta: this.bufferedDelta.delta + event.delta,
        };
      } else {
        this.flush();
        this.bufferedDelta = { ...event };
      }

      if (!this.timer) {
        this.timer = setTimeout(() => {
          this.flush();
        }, this.flushIntervalMs);
      }
      return;
    }

    // Flush any pending text before emitting control/tool/terminal events
    this.flush();
    this.emit(event);
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.bufferedDelta) {
      const pending = this.bufferedDelta;
      this.bufferedDelta = null;
      this.emit(pending);
    }
  }

  dispose(): void {
    this.flush();
  }
}
