import {
  type ContentsHit,
  findSearchMatches,
  markdownToPlainText,
  type NonThreadPrimitive,
  parseSearchQuery,
  type PdfPageHits,
  type PluginItemType,
  type ProjectSearchResult,
  type RecentItem,
  SEARCH_LIST_MAX,
  SEARCH_PDF_PAGES_MAX,
  searchExcerpt,
  type SearchItemHit,
  type SearchItemKind,
  SearchItemKindSchema,
  type SearchQuery,
  isPluginOn,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import { artifactSearchText } from './item-text.ts';
import { compareFit, type ItemTable, type SearchFit } from './search-index.ts';

/** Best pages shown per PDF; the rest are one step away. */
const PAGES_PER_PDF = 4;
/** Rows whose text is read to make an excerpt, best first. */
const MAX_CANDIDATES = 200;
const MAX_RECENT = 12;

/** How much of a title a query covers, 0 when it does not fit: "Groups" fits "groups" best. */
function titleFit(title: string, query: SearchQuery): number {
  const matches = findSearchMatches(title, query);
  if (!matches) return 0;
  const covered = matches.ranges.reduce((sum, { start, end }) => sum + end - start, 0);
  return covered / Math.max(1, title.length);
}

function searchContents(
  resources: ReturnType<FairuzDatabase['listResources']>,
  query: SearchQuery,
): ContentsHit[] {
  return resources
    .flatMap((resource) =>
      resource.toc.map(({ title, pageNum }) => ({
        hit: { resourceId: resource.id, pageNum, title },
        fit: titleFit(title, query),
      })),
    )
    .filter(({ fit }) => fit > 0)
    .toSorted((a, b) => b.fit - a.fit || a.hit.pageNum - b.hit.pageNum)
    .slice(0, SEARCH_LIST_MAX)
    .map(({ hit }) => hit);
}

type FoundItem = SearchItemHit & SearchFit;

const NO_PLACE = {
  messageId: null,
  resourceId: null,
  pageNum: null,
  primitive: null,
  plugin: null,
};

/** Whether what a plugin says of its items is a text for people, and not only for the tutor. */
export type IsReadable = (type: PluginItemType) => boolean;
const NONE_READABLE: IsReadable = () => false;

/** What fits in a project, best first. Of `kinds` only, for the tutor. */
export function searchItems(
  db: FairuzDatabase,
  projectId: string,
  typed: string,
  kinds: readonly SearchItemKind[] = SearchItemKindSchema.options,
  isReadable: IsReadable = NONE_READABLE,
): SearchItemHit[] {
  const query = parseSearchQuery(typed);
  if (query.length === 0) return [];
  const fits = db.search.items(query);
  const wants = (kind: SearchItemKind) => kinds.includes(kind);
  /**
   * Rows of a table that fit, joined by `sql` to the project (its last parameter). `CROSS JOIN` has
   * SQLite begin with what fits: by itself it goes through all of the project, which takes longer.
   */
  const rowsOf = <T>(table: ItemTable, sql: string): Array<T & SearchFit> => {
    const ids = [...fits[table]].toSorted(([, a], [, b]) => compareFit(a, b)).map(([id]) => id);
    if (ids.length === 0) return [];
    const rows = db.db.prepare(sql).all(JSON.stringify(ids), projectId) as Array<
      T & { row: number }
    >;
    return rows
      .map((row) => ({ ...row, ...(fits[table].get(row.row) as SearchFit) }))
      .toSorted(compareFit)
      .slice(0, MAX_CANDIDATES);
  };

  const found = new Map<string, FoundItem>();
  /** One entry per item, however many of its texts fit: the best place in it. */
  const add = (item: FoundItem) => {
    const key = `${item.kind}:${item.id}`;
    const other = found.get(key);
    if (!other) {
      found.set(key, item);
      return;
    }
    const [better, worse] = compareFit(item, other) < 0 ? [item, other] : [other, item];
    const placed = better.excerpt === null ? worse : better;
    found.set(key, { ...better, excerpt: placed.excerpt, messageId: placed.messageId });
  };

  if (wants('chat')) {
    for (const thread of rowsOf<{ id: string; title: string }>(
      'threads',
      `SELECT t.rowid AS row, t.id, t.title FROM json_each(?) hit
       CROSS JOIN threads t ON t.rowid = hit.value
       WHERE t.project_id = ? AND EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = t.id)`,
    )) {
      const { id, title, tier, rank } = thread;
      add({ ...NO_PLACE, kind: 'chat', id, title, excerpt: null, tier, rank });
    }
    for (const message of rowsOf<{ id: string; threadId: string; title: string; content: string }>(
      'messages',
      `SELECT m.rowid AS row, m.id, m.content, t.id AS threadId, t.title FROM json_each(?) hit
       CROSS JOIN messages m ON m.rowid = hit.value
       CROSS JOIN threads t ON t.id = m.thread_id
       WHERE t.project_id = ?`,
    )) {
      add({
        ...NO_PLACE,
        kind: 'chat',
        id: message.threadId,
        title: message.title,
        excerpt: searchExcerpt(markdownToPlainText(message.content), query),
        messageId: message.id,
        tier: message.tier,
        rank: message.rank,
      });
    }
  }

  interface PlaceRow {
    cropId: string;
    passage: string;
    resourceId: string;
    pageNum: number;
  }
  const highlight = (row: PlaceRow & SearchFit, excerpt: string | null): FoundItem => ({
    ...NO_PLACE,
    kind: 'highlight',
    id: row.cropId,
    title: searchExcerpt(row.passage, query),
    excerpt,
    resourceId: row.resourceId,
    pageNum: row.pageNum,
    tier: row.tier,
    rank: row.rank,
  });
  /** Read apart, so that many of the one that fit do not keep out those of the other. */
  const notes = (where: string) =>
    rowsOf<{ id: string; title: string; markdown: string } & PlaceRow>(
      'note_pages',
      `SELECT n.rowid AS row, n.id, n.title, n.markdown, c.id AS cropId,
              c.extracted_text AS passage, c.resource_id AS resourceId, c.page_num AS pageNum
       FROM json_each(?) hit
       CROSS JOIN note_pages n ON n.rowid = hit.value
       LEFT JOIN crops c ON c.id = n.crop_id
       WHERE n.project_id = ? AND ${where}`,
    ).map((note) => {
      const text = markdownToPlainText(note.markdown);
      return { ...note, excerpt: findSearchMatches(text, query) && searchExcerpt(text, query) };
    });
  if (wants('highlight')) {
    for (const crop of rowsOf<PlaceRow>(
      'crops',
      `SELECT c.rowid AS row, c.id AS cropId, c.extracted_text AS passage,
              c.resource_id AS resourceId, c.page_num AS pageNum FROM json_each(?) hit
       CROSS JOIN crops c ON c.rowid = hit.value
       WHERE c.project_id = ? AND c.source = 'learner'`,
    )) {
      add(highlight(crop, null));
    }
    // A note on a highlight is shown as that highlight, with the comment as its excerpt. Its own
    // title is the PDF's name and page, which is not a reason to find it.
    for (const note of notes('c.id IS NOT NULL')) {
      if (note.excerpt !== null) add(highlight(note, note.excerpt));
    }
  }
  if (wants('note')) {
    for (const { id, title, excerpt, tier, rank } of notes('c.id IS NULL')) {
      add({ ...NO_PLACE, kind: 'note', id, title, excerpt, tier, rank });
    }
  }
  if (wants('artifact')) {
    for (const artifact of rowsOf<{
      id: string;
      title: string;
      primitive: NonThreadPrimitive;
      payload: string;
    }>(
      'artifacts',
      `SELECT a.rowid AS row, a.id, a.title, a.primitive, a.payload_json AS payload
       FROM json_each(?) hit
       CROSS JOIN artifacts a ON a.rowid = hit.value
       WHERE a.project_id = ?`,
    )) {
      const text = artifactSearchText(artifact.payload);
      const { id, title, primitive, tier, rank } = artifact;
      const excerpt = findSearchMatches(text, query) ? searchExcerpt(text, query) : null;
      add({ ...NO_PLACE, kind: 'artifact', id, title, primitive, excerpt, tier, rank });
    }
  }
  if (wants('plugin_item')) {
    const { plugins } = db.getAppSettings();
    for (const item of rowsOf<{
      id: string;
      title: string;
      pluginId: string;
      type: string;
      markdown: string;
    }>(
      'plugin_items',
      `SELECT i.rowid AS row, i.id, i.title, i.plugin_id AS pluginId, i.kind AS type,
              coalesce(i.markdown, '') AS markdown
       FROM json_each(?) hit
       CROSS JOIN plugin_items i ON i.rowid = hit.value
       WHERE i.project_id = ? AND i.in_note = 0`,
    )) {
      const { id, title, pluginId, type, tier, rank } = item;
      if (!isPluginOn(plugins, pluginId)) continue;
      const plugin = { pluginId, kind: type };
      const readable = isReadable(plugin);
      // Of the others only by title: what is said of a drawing is full of words nobody looks for.
      if (!readable && titleFit(title, query) === 0) continue;
      const text = readable ? markdownToPlainText(item.markdown) : '';
      const excerpt = findSearchMatches(text, query) ? searchExcerpt(text, query) : null;
      add({ ...NO_PLACE, kind: 'plugin_item', id, title, plugin, excerpt, tier, rank });
    }
  }

  const named = (item: FoundItem) => (titleFit(item.title, query) > 0 ? 0 : 1);
  return [...found.values()]
    .toSorted((a, b) => a.tier - b.tier || named(a) - named(b) || a.rank - b.rank)
    .map(({ tier: _tier, rank: _rank, ...item }) => item);
}

/** Everything in a project that fits what was typed, best first within each kind. */
export function searchProject(
  db: FairuzDatabase,
  projectId: string,
  typed: string,
  isReadable: IsReadable = NONE_READABLE,
): ProjectSearchResult {
  const query = parseSearchQuery(typed);
  const resources = db.listResources(projectId);

  // PDFs in the order of their best page.
  const pages = new Map<string, PdfPageHits>();
  for (const { resourceId, pageNum } of db.findPages(typed, { projectId })) {
    const pdf = pages.get(resourceId) ?? { resourceId, total: 0, hits: [] };
    pages.set(resourceId, pdf);
    pdf.total++;
    if (pdf.hits.length < PAGES_PER_PDF) {
      pdf.hits.push({ pageNum, excerpt: db.pageExcerpt(resourceId, pageNum, typed) });
    }
  }

  return {
    pdfs: resources
      .map(({ id, title }) => ({ id, fit: titleFit(title, query) }))
      .filter(({ fit }) => fit > 0)
      .toSorted((a, b) => b.fit - a.fit)
      .map(({ id }) => id),
    contents: searchContents(resources, query),
    pages: [...pages.values()],
    items: searchItems(db, projectId, typed, undefined, isReadable).slice(0, SEARCH_LIST_MAX),
    unsearchable: db.listUnsearchablePages(projectId),
  };
}

/** All pages of one PDF that fit, in page order. */
export function searchPdfPages(
  db: FairuzDatabase,
  scope: { projectId: string; resourceId: string },
  typed: string,
): PdfPageHits {
  const pages = db.findPages(typed, scope);
  return {
    resourceId: scope.resourceId,
    total: pages.length,
    hits: pages
      .slice(0, SEARCH_PDF_PAGES_MAX)
      .toSorted((a, b) => a.pageNum - b.pageNum)
      .map(({ pageNum }) => ({
        pageNum,
        excerpt: db.pageExcerpt(scope.resourceId, pageNum, typed),
      })),
  };
}

/** What the learner worked on lately, newest first. */
export function listRecentItems(db: FairuzDatabase, projectId: string): RecentItem[] {
  const recent: Array<RecentItem & { at: string }> = [];
  const add = (item: Pick<RecentItem, 'kind' | 'id' | 'title'> & Partial<RecentItem>, at: string) =>
    recent.push({ pageNum: null, primitive: null, plugin: null, ...item, at });
  for (const { id, title, lastPage, lastViewedAt, pageCount } of db.listResources(projectId)) {
    if (!lastPage || !lastViewedAt) continue;
    const pageNum = pageCount ? Math.min(lastPage, pageCount) : lastPage;
    add({ kind: 'pdf', id, title, pageNum }, lastViewedAt);
  }
  for (const { id, title, messageCount, updatedAt } of db.listThreads({ projectId })) {
    if (messageCount > 0) add({ kind: 'chat', id, title }, updatedAt);
  }
  for (const { id, title, anchor, updatedAt } of db.listNotePagesWorkedOn(projectId)) {
    if (!anchor) add({ kind: 'note', id, title }, updatedAt);
  }
  for (const { id, title, pluginId, kind, updatedAt } of db.items.shownWorkedOn(projectId)) {
    add({ kind: 'plugin_item', id, title, plugin: { pluginId, kind } }, updatedAt);
  }
  for (const { id, title, primitive, updatedAt } of db.listArtifacts({ projectId })) {
    add({ kind: 'artifact', id, title, primitive }, updatedAt);
  }
  return recent
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_RECENT)
    .map(({ at: _at, ...item }) => item);
}
