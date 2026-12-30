import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aboutFile,
  citationLink,
  citedTextInAddress,
  collectNoteItemRefs,
  comparePlaced,
  isStandaloneNotePage,
  bringsResult,
  isUnspoken,
  mistakeMarkdown,
  mapOutsideCode,
  replaceAttachments,
  messageText,
  notesWritten,
  takesSeveral,
  withItemPictures,
  type Artifact,
  type Mistake,
  type Placed,
  type PluginItem,
  type Resource,
  type Thread,
  type NotePageDetailResult,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { resultAsSeen } from '../tools/chat-tools.ts';
import { noteInMarkdown, withWaiting } from '../tools/note-tools.ts';
import { userError } from '../user-error.ts';

function slugify(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'fairuz-project';
}

const cite = ({ resourceId, pageNum }: { resourceId?: string; pageNum: number }) =>
  resourceId ? citationLink(`p. ${pageNum}`, resourceId, pageNum) : `[p. ${pageNum}]`;

function formatArtifactSection(artifact: Artifact, titlesById: Map<string, string>): string {
  const lines: string[] = [
    `### ${artifact.title} (\`${artifact.primitive}\`${artifact.pinned ? ' · pinned' : ''})`,
    '',
  ];

  switch (artifact.primitive) {
    case 'mistake':
      lines.push(mistakeMarkdown(artifact.payload, cite).trim());
      break;
    case 'assessment': {
      lines.push(`*Mode: \`${artifact.payload.mode}\`*`);
      if (artifact.payload.timeLimitSeconds) {
        lines.push(`*Time limit: ${Math.round(artifact.payload.timeLimitSeconds / 60)} min*`);
      }
      if (artifact.payload.instructions) {
        lines.push('', artifact.payload.instructions);
      }
      lines.push('');
      for (let i = 0; i < artifact.payload.items.length; i++) {
        const item = artifact.payload.items[i];
        if (!item) continue;
        lines.push(`#### Item ${i + 1} (\`${item.kind}\`)`);
        lines.push('', item.prompt);
        if (item.choices.length > 0) {
          lines.push('');
          if (takesSeveral(item)) lines.push('*Choose all that apply.*', '');
          for (const choice of item.choices) {
            // Code or a table goes on under its letter.
            lines.push(`- **${choice.id}.** ${choice.text.replaceAll('\n', '\n  ')}`);
          }
        }
        if (item.rubric) {
          lines.push('', `> **Rubric:** ${item.rubric.replaceAll('\n', '\n> ')}`);
        }
        lines.push('');
      }
      break;
    }
  }

  lines.push('');
  return rewriteExportCitations(lines.join('\n'), titlesById);
}

function formatResourcesSection(resources: Resource[]): string {
  if (resources.length === 0) return '_No resources imported yet._\n';
  const lines = ['| Title | Pages | Script | Capture |', '| :-- | :-- | :-- | :-- |'];
  for (const r of resources) {
    lines.push(
      `| ${r.title.replaceAll('|', '\\|')} | ${r.pageCount} | \`${r.scriptDirection}\` | \`${r.captureProfile}\` |`,
    );
  }
  lines.push('');
  for (const file of resources) {
    const about = aboutFile(file);
    if (about) lines.push(`**${file.title}:** ${about.replaceAll('\n', ' ')}`, '');
  }
  return lines.join('\n');
}

function formatMistakesSection(mistakes: Mistake[]): string {
  if (mistakes.length === 0) return '_No mistakes logged yet._\n';
  const lines = ['| Status | Error Type | Topic |', '| :-- | :-- | :-- |'];
  for (const m of mistakes) {
    const status = m.resolved ? 'Put away' : 'Open';
    lines.push(`| ${status} | \`${m.errorType}\` | ${m.topic.replaceAll('|', '\\|')} |`);
  }
  lines.push('');
  return lines.join('\n');
}

const EXPORT_CITATION_RE =
  /\[((?:\\.|[^\]\\])*)\]\(fairuz-resource:([^)#\s]+)#page=(\d+)[^)\s]*\)/g;

function rewriteExportCitations(markdown: string, titlesById: Map<string, string>): string {
  return mapOutsideCode(citedTextInAddress(markdown), (prose) =>
    prose.replace(
      EXPORT_CITATION_RE,
      (
        full,
        _text: string,
        resourceId: string,
        pageStr: string,
        offset: number,
        source: string,
      ) => {
        let backslashes = 0;
        for (let i = offset - 1; i >= 0 && source[i] === '\\'; i--) backslashes++;
        if (backslashes % 2 === 1) return full;

        const title = titlesById.get(resourceId);
        if (!title) return `[p. ${pageStr}]`;
        const safeTitle = title.replace(/\[|\]/g, '\\$&');
        return `[${safeTitle}, p. ${pageStr}]`;
      },
    ),
  );
}

/** Attachments as words. A page number alone does not say which PDF it is in. */
function nameAttachedPages(
  db: FairuzDatabase,
  markdown: string,
  titlesById: Map<string, string>,
): string {
  return replaceAttachments(markdown, ({ kind, id, text }, label) => {
    if (text) return `“${text}”`;
    const crop = kind === 'capture' ? db.getCrop(id) : null;
    const title = crop && titlesById.get(crop.resourceId);
    return title ? `[${title.replace(/\[|\]/g, '\\$&')}, ${label}]` : label;
  });
}

/** All that is in a note, with what the tutor added and waits to be put in. */
export const noteText = (db: FairuzDatabase, notePageId: string): string =>
  resolveNoteMarkdownForExport(db, db.getNotePageDetail(notePageId));

function resolveNoteMarkdownForExport(
  db: FairuzDatabase,
  detail: NotePageDetailResult | null,
): string {
  return detail ? withWaiting(db, detail.notePage.id, savedNoteMarkdown(db, detail)) : '';
}

function savedNoteMarkdown(db: FairuzDatabase, detail: NotePageDetailResult): string {
  if (!detail.content) return detail.markdown.trim();
  let doc: unknown;
  try {
    doc = JSON.parse(detail.content);
  } catch {
    return detail.markdown.trim();
  }
  const items = new Map<string, PluginItem>();
  for (const { itemId } of collectNoteItemRefs(doc)) {
    const item = db.items.get(itemId);
    if (item) items.set(itemId, item);
  }
  return noteInMarkdown(withItemPictures(doc, items), detail.markdown);
}

function formatNotesSection(db: FairuzDatabase, projectId: string, resources: Resource[]): string {
  const notePages = db.listNotePages(projectId).filter(isStandaloneNotePage);
  if (notePages.length === 0) return '_No notes saved yet._\n';
  const titlesById = new Map(resources.map((r) => [r.id, r.title]));
  const lines: string[] = [];
  for (const page of notePages) {
    const detail = db.getNotePageDetail(page.id);
    const body = rewriteExportCitations(resolveNoteMarkdownForExport(db, detail), titlesById);
    lines.push(`### ${page.title}`, '', body || '_Empty note._', '');
  }
  return lines.join('\n');
}

function formatHighlightNotesSection(
  db: FairuzDatabase,
  projectId: string,
  resources: Resource[],
): string {
  const titlesById = new Map(resources.map((r) => [r.id, r.title]));
  const resourceOrder = new Map(resources.map((r, idx) => [r.id, idx]));

  const entries: Array<{
    resourceId: string;
    pageNum: number;
    at: Placed | null;
    quote: string;
    body: string;
  }> = [];

  for (const page of db.listNotePages(projectId)) {
    if (!page.anchor) continue;
    const detail = db.getNotePageDetail(page.id);
    const body = rewriteExportCitations(resolveNoteMarkdownForExport(db, detail), titlesById);
    if (!body) continue;
    const crop = db.getCrop(page.anchor.cropId);
    const passage = (crop?.written ?? crop?.extractedText)?.trim() || 'Selected area';
    entries.push({
      resourceId: page.anchor.resourceId,
      pageNum: crop?.pageNum ?? page.anchor.pageNum,
      at: crop,
      quote: passage,
      body,
    });
  }

  if (entries.length === 0) return '_No highlight notes saved yet._\n';

  entries.sort((a, b) => {
    const ra = resourceOrder.get(a.resourceId) ?? Number.MAX_SAFE_INTEGER;
    const rb = resourceOrder.get(b.resourceId) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    if (a.resourceId !== b.resourceId) return a.resourceId.localeCompare(b.resourceId);
    if (a.pageNum !== b.pageNum) return a.pageNum - b.pageNum;
    return a.at && b.at ? comparePlaced(a.at, b.at) : 0;
  });

  const lines: string[] = [];
  let currentResourceId: string | null = null;
  for (const entry of entries) {
    if (entry.resourceId !== currentResourceId) {
      currentResourceId = entry.resourceId;
      const title = titlesById.get(entry.resourceId) ?? entry.resourceId;
      lines.push(`### ${title}`, '');
    }
    const quoted = entry.quote
      .split('\n')
      .map((line) => (line.trim().length > 0 ? `> ${line}` : '>'))
      .join('\n');
    lines.push(`#### p. ${entry.pageNum}`, '', quoted, '', entry.body, '');
  }
  return lines.join('\n');
}

function formatThreadsSection(
  db: FairuzDatabase,
  threads: Thread[],
  titlesById: Map<string, string>,
): string {
  if (threads.length === 0) return '_No study threads yet._\n';
  const lines: string[] = [];
  for (const thread of threads) {
    const pageTag = thread.pageNum ? ` · p. ${thread.pageNum}` : '';
    lines.push(`### ${thread.title} (\`${thread.scope}\`${pageTag})`, '');
    const messages = db
      .listMessages(thread.id)
      .filter((msg) => !isUnspoken(msg) || bringsResult(msg));
    if (messages.length === 0) {
      lines.push('_No messages yet._', '');
      continue;
    }
    for (const msg of messages) {
      const result = resultAsSeen(db, msg);
      if (result) {
        lines.push(`_${result}_`, '');
        continue;
      }
      const text = messageText(msg);
      const wrote = notesWritten(msg.steps).flatMap((id) => db.getNotePage(id)?.title ?? []);
      if (!text.trim() && wrote.length > 0) {
        lines.push(`_Wrote in the notes: ${wrote.join(', ')}_`, '');
        continue;
      }
      const label = msg.role === 'user' ? 'Learner' : msg.role === 'assistant' ? 'Tutor' : 'System';
      lines.push(
        `**${label}:**`,
        '',
        rewriteExportCitations(nameAttachedPages(db, text, titlesById), titlesById),
        '',
      );
    }
  }
  return lines.join('\n');
}

/** What is in the sidebar's items that plugins could describe, also while the plugin is off. */
function formatPluginItems(
  db: FairuzDatabase,
  projectId: string,
  titlesById: Map<string, string>,
): string[] {
  const described = db.items.list(projectId, { inNote: false }).flatMap((item) => {
    const markdown = db.items.saved(item.id).markdown?.trim();
    if (!markdown) return [];
    return [
      `### ${item.title} (\`${item.kind}\`)`,
      '',
      rewriteExportCitations(markdown, titlesById),
      '',
    ];
  });
  return described.length > 0 ? ['## Plugin items', '', ...described] : [];
}

export function exportProjectMarkdown(
  db: FairuzDatabase,
  exportsDir: string,
  projectId: string,
  writeToDisk = true,
): { markdown: string; filePath: string | null } {
  const project = db.getProject(projectId);
  if (!project) {
    throw userError('project_not_found', {}, `Project not found: ${projectId}`);
  }

  const resources = db.listResources(projectId);
  const artifacts = db.listArtifacts({ projectId });
  const mistakes = db.listMistakes({ projectId });
  const threads = db.listThreads({ projectId });
  const titlesById = new Map(resources.map((r) => [r.id, r.title]));
  const exportedAt = new Date().toISOString();

  const sections: string[] = [
    `# ${project.name}`,
    '',
    project.purpose ? `${project.purpose}\n` : '',
    `> Exported from Fairuz on ${exportedAt}`,
    '',
    '## Resources',
    '',
    formatResourcesSection(resources),
    '## Notes',
    '',
    formatNotesSection(db, projectId, resources),
    '## Highlight notes',
    '',
    formatHighlightNotesSection(db, projectId, resources),
    ...formatPluginItems(db, projectId, titlesById),
    '## Artifacts',
    '',
    artifacts.length === 0
      ? '_No artifacts saved yet._\n'
      : artifacts.map((a) => formatArtifactSection(a, titlesById)).join('\n'),
    '## Mistake Log',
    '',
    formatMistakesSection(mistakes),
    '## Study Threads',
    '',
    formatThreadsSection(db, threads, titlesById),
  ];

  const markdown =
    sections
      .filter((s) => s !== undefined)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n';

  let filePath: string | null = null;
  if (writeToDisk) {
    mkdirSync(exportsDir, { recursive: true });
    const stamp = exportedAt.replace(/[:.]/g, '-');
    filePath = join(exportsDir, `${slugify(project.name)}-${stamp}.md`);
    writeFileSync(filePath, markdown, 'utf8');
  }

  return { markdown, filePath };
}
