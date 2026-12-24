import { existsSync, type FSWatcher, readdirSync, readFileSync, statSync, watch } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { type SkillDefinition, SkillFrontmatterSchema } from '@fairuz/contracts';

function stripQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  return stripQuotes(trimmed);
}

/** Zero-dependency YAML frontmatter parser covering scalars and 1-level nested maps (`fr:`). */
export function parseSkillMarkdown(markdown: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(markdown);
  if (!match?.[1]) {
    throw new Error('Missing YAML frontmatter block (--- ... ---)');
  }

  const result: Record<string, unknown> = {};
  let nested: Record<string, unknown> | null = null;

  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;

    const [, indent, key, raw = ''] = /^( {2})?([A-Za-z0-9_]+):\s*(.*)$/.exec(line) ?? [];
    if (!key) continue;
    if (indent) {
      if (nested) nested[key] = parseInlineValue(raw);
    } else if (raw.trim()) {
      result[key] = parseInlineValue(raw);
      nested = null;
    } else {
      nested = {};
      result[key] = nested;
    }
  }

  return {
    frontmatter: result,
    body: (match[2] ?? '').trim(),
  };
}

function collectSkillFiles(rootDir: string): string[] {
  if (!existsSync(rootDir)) return [];
  const files: string[] = [];

  const walk = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.toLowerCase().endsWith('.md') &&
        entry.name.toLowerCase() !== 'readme.md'
      ) {
        files.push(fullPath);
      }
    }
  };

  walk(rootDir);
  files.sort();
  return files;
}

export interface SkillLoaderOptions {
  skillsDir: string;
  watch?: boolean;
  debounceMs?: number;
  onReload?: (skills: SkillDefinition[], warnings: string[]) => void;
}

export class SkillLoader {
  readonly skillsDir: string;
  private readonly debounceMs: number;
  private readonly onReload?: (skills: SkillDefinition[], warnings: string[]) => void;
  private skills: SkillDefinition[] = [];
  private warnings: string[] = [];
  private watchers: FSWatcher[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(options: SkillLoaderOptions) {
    this.skillsDir = options.skillsDir;
    this.debounceMs = options.debounceMs ?? 150;
    this.onReload = options.onReload;
    this.reload();
    if (options.watch !== false) {
      this.startWatching();
    }
  }

  list(): { skills: SkillDefinition[]; warnings: string[] } {
    return {
      skills: [...this.skills],
      warnings: [...this.warnings],
    };
  }

  getById(skillId: string): SkillDefinition | null {
    return this.skills.find((s) => s.frontmatter.id === skillId) ?? null;
  }

  reload(): { skills: SkillDefinition[]; warnings: string[] } {
    const loaded: SkillDefinition[] = [];
    const warnings: string[] = [];
    const seenIds = new Set<string>();

    for (const filePath of collectSkillFiles(this.skillsDir)) {
      try {
        const raw = readFileSync(filePath, 'utf8');
        const parsedMd = parseSkillMarkdown(raw);
        const rel = relative(this.skillsDir, filePath);
        const relParts = rel.split(sep).filter(Boolean);
        const inferredPack = relParts.length > 1 ? (relParts[0] ?? 'core') : 'core';

        const frontmatter = SkillFrontmatterSchema.parse(parsedMd.frontmatter);
        if (seenIds.has(frontmatter.id)) {
          warnings.push(`Duplicate skill id "${frontmatter.id}" in ${rel}; skipping.`);
          continue;
        }
        seenIds.add(frontmatter.id);

        const pack = frontmatter.pack ?? inferredPack;
        const updatedAt = statSync(filePath).mtime.toISOString();
        loaded.push({
          frontmatter: { ...frontmatter, pack },
          pack,
          body: parsedMd.body,
          filePath,
          updatedAt,
        });
      } catch (err) {
        const label = basename(filePath);
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Failed to load skill "${label}": ${msg}`);
      }
    }

    this.skills = loaded;
    this.warnings = warnings;
    return this.list();
  }

  private scheduleReload(): void {
    if (this.closed) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.closed) return;
      const result = this.reload();
      this.onReload?.(result.skills, result.warnings);
    }, this.debounceMs);
  }

  private startWatching(): void {
    if (!existsSync(this.skillsDir)) return;

    try {
      const watcher = watch(this.skillsDir, { recursive: true }, (_event, filename) => {
        if (!filename || filename.toLowerCase().endsWith('.md')) {
          this.scheduleReload();
        }
      });
      watcher.on('error', () => {
        // Ignore transient watch errors on platforms with limited recursive support.
      });
      this.watchers.push(watcher);
      return;
    } catch {
      // Fallback: watch root directory and immediate pack subdirectories individually.
    }

    const dirsToWatch = [this.skillsDir];
    try {
      for (const entry of readdirSync(this.skillsDir, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          dirsToWatch.push(join(this.skillsDir, entry.name));
        }
      }
    } catch {
      return;
    }

    for (const dir of dirsToWatch) {
      try {
        const watcher = watch(dir, () => {
          this.scheduleReload();
        });
        watcher.on('error', () => {});
        this.watchers.push(watcher);
      } catch {
        // Ignore unwatcheable subdirectory.
      }
    }
  }

  close(): void {
    this.closed = true;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const watcher of this.watchers) {
      watcher.close();
    }
    this.watchers = [];
  }
}
