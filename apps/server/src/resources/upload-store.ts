import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, openSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { removeLeftover, removeLeftoverSoon } from '../managed-files.ts';
import { userError } from '../user-error.ts';

const MB = 1024 * 1024;
/** A PDF is read into memory whole. */
const MAX_UPLOAD_MB = 1024;
/** An import that never came, because the window was closed or Fairuz stopped. */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

/** Files the renderer sent and has not imported yet, one per upload. */
export class UploadStore {
  private readonly dir: string;
  private readonly maxMb: number;

  constructor(dir: string, options?: { maxMb?: number }) {
    this.dir = dir;
    this.maxMb = options?.maxMb ?? MAX_UPLOAD_MB;
  }

  /** `expectedBytes`: what the sender says is coming, to refuse it before any of it is written. */
  async receive(body: Readable, expectedBytes: number | null): Promise<string> {
    const tooLarge = () =>
      userError('file_too_large', { maxMb: this.maxMb }, `Upload exceeds ${this.maxMb} MB`);
    if (expectedBytes !== null && expectedBytes > this.maxMb * MB) throw tooLarge();
    mkdirSync(this.dir, { recursive: true });
    const uploadId = `up_${randomUUID().replaceAll('-', '')}`;
    const path = join(this.dir, uploadId);
    const { maxMb } = this;
    try {
      await pipeline(
        body,
        async function* (chunks: AsyncIterable<Buffer>) {
          let received = 0;
          for await (const chunk of chunks) {
            received += chunk.byteLength;
            if (received > maxMb * MB) throw tooLarge();
            yield chunk;
          }
        },
        // Opened by itself, the stream could make the file only after it was removed below.
        createWriteStream(path, { fd: openSync(path, 'wx') }),
      );
    } catch (err) {
      await removeLeftover(path);
      throw err;
    }
    return uploadId;
  }

  /** `uploadId` has the shape the contract asks for, so it cannot lead out of the folder. */
  pathOf(uploadId: string): string {
    const path = join(this.dir, uploadId);
    if (!existsSync(path)) throw userError('upload_failed', {}, `Upload not found: ${uploadId}`);
    return path;
  }

  sizeOf(uploadId: string): number {
    return statSync(this.pathOf(uploadId)).size;
  }

  discard(uploadIds: readonly string[]): void {
    for (const id of uploadIds) removeLeftoverSoon(join(this.dir, id));
  }

  removeAbandoned(now = Date.now()): void {
    if (!existsSync(this.dir)) return;
    for (const name of readdirSync(this.dir)) {
      const path = join(this.dir, name);
      if (now - statSync(path).mtimeMs > ABANDONED_AFTER_MS) removeLeftoverSoon(path);
    }
  }
}
