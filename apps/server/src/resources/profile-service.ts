import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { type GlobalProfile, PROFILE_PROMPT_MAX_CHARS } from '@fairuz/contracts';
import { writeFileAtomic } from '../managed-files.ts';
import { userError } from '../user-error.ts';

function versionOf(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 16);
}

export class ProfileService {
  readonly filePath: string;
  private readonly persistToDisk: boolean;
  private memoryContent = '';
  private memoryUpdatedAt: string | null = null;

  constructor(filePath: string, options?: { persistToDisk?: boolean }) {
    this.filePath = filePath;
    this.persistToDisk = options?.persistToDisk ?? true;
  }

  getProfile(): GlobalProfile {
    if (!this.persistToDisk) {
      return {
        content: this.memoryContent,
        updatedAt: this.memoryUpdatedAt,
        version: versionOf(this.memoryContent),
        filePath: this.filePath,
      };
    }

    if (!existsSync(this.filePath)) {
      return {
        content: '',
        updatedAt: null,
        version: versionOf(''),
        filePath: this.filePath,
      };
    }

    const content = readFileSync(this.filePath, 'utf8');
    const updatedAt = statSync(this.filePath).mtime.toISOString();
    return { content, updatedAt, version: versionOf(content), filePath: this.filePath };
  }

  /**
   * Refuses when the note is no longer the one the edit started from (`baseVersion`): the file is
   * the learner's to edit elsewhere too, and either text could be the one they want to keep.
   */
  updateProfile(content: string, baseVersion: string): GlobalProfile {
    if (this.getProfile().version !== baseVersion) {
      throw userError('profile_changed', {}, 'The note changed since it was opened');
    }
    const normalized = content.trimEnd() + '\n';
    if (!this.persistToDisk) {
      this.memoryContent = normalized;
      this.memoryUpdatedAt = new Date().toISOString();
      return {
        content: this.memoryContent,
        updatedAt: this.memoryUpdatedAt,
        version: versionOf(this.memoryContent),
        filePath: this.filePath,
      };
    }

    mkdirSync(dirname(this.filePath), { recursive: true });
    // Through a link the learner may have made, instead of replacing it.
    writeFileAtomic(
      existsSync(this.filePath) ? realpathSync(this.filePath) : this.filePath,
      normalized,
    );
    const updatedAt = statSync(this.filePath).mtime.toISOString();
    return {
      content: normalized,
      updatedAt,
      version: versionOf(normalized),
      filePath: this.filePath,
    };
  }

  /**
   * Returns a compact prompt suffix only when the learner has saved a custom `profile.md`,
   * capped at `PROFILE_PROMPT_MAX_CHARS` so it never bloats provider context windows.
   */
  getPromptSection(): string {
    const profile = this.getProfile();
    if (!profile.updatedAt) return '';
    const trimmed = profile.content.trim();
    if (!trimmed) return '';
    const snippet =
      trimmed.length > PROFILE_PROMPT_MAX_CHARS
        ? `${trimmed.slice(0, PROFILE_PROMPT_MAX_CHARS)}\n…`
        : trimmed;
    return `\n\nLearner global profile preferences (profile.md — never contains subject mastery):\n${snippet}`;
  }
}
