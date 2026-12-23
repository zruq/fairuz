import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  findSearchMatches,
  markdownToPlainText,
  NEAR_WORDS,
  type SearchQuery,
  type SearchTerm,
  type SearchVariant,
  sameWordForms,
  searchWords,
} from '@fairuz/contracts';
import { artifactSearchText } from './item-text.ts';

/**
 * The full-text index behind search. It holds texts reduced to the words search compares
 * (`searchWords`), not the texts themselves, so matching is the same as on the page and in
 * excerpts. Each entry also keeps a mark of the text it was made from, to tell when another
 * program changed it. The version in a table's name goes up whenever the reduction or the mark
 * changes: the index is then built anew. Drop the one before in a new step (`schema/steps.ts`).
 */
const PAGE_INDEX = 'page_search_v3';
const ITEM_INDEX = 'item_search_v3';
export const SEARCH_INDEXES: readonly string[] = [PAGE_INDEX, ITEM_INDEX];
/** The `id` of every entry of an index. Delete entries from here: see `addEntryViews`. */
const entriesOf = (index: string) => `${index}_entries`;
/** Pages compared with the index at a time. Far quicker than indexing one. */
const PAGES_COMPARED_PER_STEP = 100;

/** Marks stay part of a word: they are how scripts such as Devanagari write vowels. */
const TOKENIZER = `unicode61 remove_diacritics 0 categories 'L* N* Co M*'`;

/**
 * What the item index covers. An entry's row id is its row's id in `table` times 8, plus its
 * place in this list: only ever add to the end. `text` is all the entry is made from, and `words`
 * what it is reduced to; both take the row's name.
 */
const ITEM_SOURCES = [
  {
    table: 'messages',
    text: (row: string) => `${row}.content`,
    words: (row: string) => `markdown_words(${row}.content)`,
  },
  {
    table: 'note_pages',
    text: (row: string) => `${row}.title || char(10) || ${row}.markdown`,
    words: (row: string) => `markdown_words(${row}.title || char(10) || ${row}.markdown)`,
  },
  {
    table: 'artifacts',
    text: (row: string) => `${row}.title || char(10) || ${row}.payload_json`,
    words: (row: string) =>
      `page_words(${row}.title) || ' ' || artifact_words(${row}.payload_json)`,
  },
  {
    table: 'crops',
    text: (row: string) => `${row}.extracted_text`,
    words: (row: string) => `page_words(${row}.extracted_text)`,
  },
  {
    table: 'threads',
    text: (row: string) => `${row}.title`,
    words: (row: string) => `page_words(${row}.title)`,
  },
  {
    // The Markdown of every one, also of those that are only found by title: which these are is
    // said by their plugin, and that can change (`searchItems`).
    table: 'plugin_items',
    text: (row: string) => `${row}.title || char(10) || coalesce(${row}.markdown, '')`,
    words: (row: string) =>
      `page_words(${row}.title) || ' ' || markdown_words(coalesce(${row}.markdown, ''))`,
  },
] as const;
const PAGE_SOURCE = {
  text: (row: string) => `${row}.content`,
  words: (row: string) => `page_words(${row}.content)`,
};
type Source = typeof PAGE_SOURCE;
const MAX_SOURCES = 8;
export type ItemTable = (typeof ITEM_SOURCES)[number]['table'];

/** How well a text fits: the lower the `tier`, the closer together the words are. */
export interface SearchFit {
  tier: number;
  rank: number;
}

export function compareFit(a: SearchFit, b: SearchFit): number {
  return a.tier - b.tier || a.rank - b.rank;
}

const wordsOf = (text: unknown) =>
  typeof text === 'string'
    ? searchWords(text)
        .map((word) => word.text)
        .join(' ')
    : '';

/** A number that changes with the text. */
const markOf = (text: unknown) =>
  createHash('sha1')
    .update(typeof text === 'string' ? text : '')
    .digest()
    .readUIntBE(0, 6);

/** Two ways of writing each of twelve words would be thousands of combinations. */
const MAX_COMBINATIONS = 24;

const phrase = ({ words, open }: SearchVariant) => `"${words.join(' ')}"${open ? ' *' : ''}`;

/**
 * The ways of writing the terms, each as a list with one variant per term. When there are too many,
 * those closest to what was typed are kept.
 */
function combinations(terms: readonly SearchTerm[]): SearchVariant[][] {
  let all: Array<{ parts: SearchVariant[]; changes: number }> = [{ parts: [], changes: 0 }];
  for (const { variants } of terms) {
    all = all
      .flatMap(({ parts, changes }) =>
        variants.map((variant, i) => ({ parts: [...parts, variant], changes: changes + i })),
      )
      .toSorted((a, b) => a.changes - b.changes)
      .slice(0, MAX_COMBINATIONS);
  }
  return all.map(({ parts }) => parts);
}

/** The terms within `distance` words of each other, in any order. */
function near(terms: readonly SearchTerm[], distance: number): string {
  return combinations(terms)
    .map((parts) => `NEAR(${parts.map(phrase).join(' ')}, ${distance})`)
    .join(' OR ');
}

/** The terms as whole words: "group" is then found in "groups", but not in "grouping". */
function asWholeWords(query: SearchQuery): SearchQuery {
  return query.map((term) => {
    const forms = new Map<string, SearchVariant>();
    for (const { words, open, unsure } of term.variants) {
      if (unsure) continue;
      const word = words.at(-1) ?? '';
      for (const form of open ? sameWordForms(word) : [word]) {
        const whole = [...words.slice(0, -1), form];
        forms.set(whole.join(' '), { words: whole, open: false });
      }
    }
    return { ...term, variants: [...forms.values()] };
  });
}

/** Any way of writing a term. */
const anyVariant = ({ variants }: SearchTerm) => `(${variants.map(phrase).join(' OR ')})`;

/** The terms one after the other. */
const inOrder = (query: SearchQuery) =>
  combinations(query)
    .map((parts) => {
      const words = parts.flatMap((part) => part.words);
      return phrase({ words, open: parts.at(-1)?.open ?? false });
    })
    .join(' OR ');

/** FTS5 queries from strictest to loosest; every match of one is also a match of the last. */
function ftsQueries(query: SearchQuery): string[] {
  const major = query.filter((term) => !term.minor);
  const all = major.map(anyVariant).join(' AND ');
  const whole = asWholeWords(query);
  if (query.length === 1) return [whole.map(anyVariant).join(), all];
  const asTyped = [inOrder(whole), inOrder(query)];
  const length = query.reduce((sum, term) => sum + (term.variants[0]?.words.length ?? 1), 0);
  // Side by side, but in another order or with other endings: "groupes distingués".
  const together = near(query, length - 2);
  if (major.length === 1) return [...asTyped, together, all];
  return [...asTyped, together, near(major, length + NEAR_WORDS), all];
}

/** Pages of the index put together at a time: about 20 ms, also of 100,000 pages of text. */
const MERGED_AT_ONCE = 500;
/** FTS5 keeps what it notes as deleted from this id on, in the `_data` table of an index. */
const FIRST_DELETED = 2n ** 53n;

/**
 * Makes one of all the parts of an index. FTS5 only notes that a text is gone, and has its words
 * until then; its `secure-delete` does nothing for an index that is `contentless_delete`. `goesOn`
 * is asked after each step: false stops there, and the next time goes on with it.
 */
export async function mergeIndex(
  db: DatabaseSync,
  index: string,
  goesOn: () => Promise<boolean>,
): Promise<void> {
  const changes = db.prepare('SELECT total_changes() AS made');
  const made = () => (changes.get() as { made: number }).made;
  const merge = db.prepare(`INSERT INTO ${index} (${index}, rank) VALUES ('merge', ?)`);
  // The first one takes all parts together, and the others go on with that (SQLite's FTS5, 6.8).
  let isSecondRound = false;
  for (let pages = -MERGED_AT_ONCE; ;) {
    const before = made();
    merge.run(pages);
    const isDone = made() - before < 2;
    if (!(await goesOn())) return;
    if (!isDone) {
      pages = MERGED_AT_ONCE;
      continue;
    }
    // Something was deleted after its words were put together with the others, maybe the last time:
    // once more, from the beginning. Only once, or it would never end while pages go on changing.
    if (isSecondRound || !hasDeletedIn(db, index)) return;
    isSecondRound = true;
    pages = -MERGED_AT_ONCE;
  }
}

const hasDeletedIn = (db: DatabaseSync, index: string): boolean =>
  db.prepare(`SELECT 1 FROM ${index}_data WHERE id >= ? LIMIT 1`).get(FIRST_DELETED) !== undefined;

export class SearchIndex {
  private readonly db: DatabaseSync;
  private readonly available: boolean;
  /** Pages up to this row are as the index has them; from then on the triggers keep them so. */
  private comparedTo = 0;
  private hasAllPages = false;

  /** Changes nothing in the database yet. Without FTS5 every search reads the texts instead. */
  constructor(db: DatabaseSync, fts5Available: boolean) {
    this.db = db;
    this.available = fts5Available;
    const pure = { deterministic: true };
    db.function('page_words', pure, wordsOf);
    db.function('markdown_words', pure, (text) => wordsOf(markdownToPlainText(String(text ?? ''))));
    db.function('artifact_words', pure, (json) => wordsOf(artifactSearchText(String(json ?? ''))));
    db.function('text_mark', pure, markOf);
  }

  /**
   * Adds the empty index where there is none. Part of the upgrade, so that no other launch sees a
   * finished database without it and takes that for damage.
   */
  createTables(): void {
    if (!this.available) return;
    for (const index of SEARCH_INDEXES) {
      this.db.exec(
        `CREATE VIRTUAL TABLE IF NOT EXISTS ${index}
         USING fts5(words, mark UNINDEXED, content='', contentless_delete=1,
                    contentless_unindexed=1, tokenize="${TOKENIZER}");`,
      );
    }
  }

  /** Brings the index up to date and keeps it so. Call once the tables it covers exist. */
  start(): void {
    if (!this.available) return;
    this.createTables();
    this.addEntryViews();
    this.keepInStep(PAGE_INDEX, 'page_texts', (row) => `${row}.rowid`, PAGE_SOURCE);
    ITEM_SOURCES.forEach((source, i) =>
      this.keepInStep(
        ITEM_INDEX,
        source.table,
        (row) => `${row}.rowid * ${MAX_SOURCES} + ${i}`,
        source,
      ),
    );
    this.dropLeftovers(PAGE_INDEX, 'SELECT rowid FROM page_texts');
    this.dropLeftovers(
      ITEM_INDEX,
      ITEM_SOURCES.map(({ table }, i) => `SELECT rowid * ${MAX_SOURCES} + ${i} FROM ${table}`).join(
        ' UNION ALL ',
      ),
    );
    ITEM_SOURCES.forEach(({ table, text, words }, i) => {
      const id = `t.rowid * ${MAX_SOURCES} + ${i}`;
      this.db.exec(
        `DELETE FROM ${entriesOf(ITEM_INDEX)} WHERE id IN (
           SELECT ${id} FROM ${table} t INNER JOIN ${ITEM_INDEX} i ON i.rowid = ${id}
           WHERE i.mark <> text_mark(${text('t')})
         );
         INSERT INTO ${ITEM_INDEX}(rowid, words, mark)
         SELECT ${id}, ${words('t')}, text_mark(${text('t')}) FROM ${table} t
         WHERE ${id} NOT IN (SELECT id FROM ${ITEM_INDEX}_docsize);`,
      );
    });
  }

  /**
   * Views to delete entries through. FTS5 keeps what was deleted in rows of its own, with ids past
   * what a JavaScript number can hold, and SQLite takes the last one for the connection's last new
   * row. Every `run()` reports that one, whatever it changes, and Node 26 throws when it does not
   * fit. When a trigger ends, SQLite goes back to the last new row from before it.
   */
  private addEntryViews(): void {
    for (const index of SEARCH_INDEXES) {
      this.db.exec(`
        CREATE TEMP VIEW ${entriesOf(index)} AS SELECT rowid AS id FROM main.${index};
        CREATE TEMP TRIGGER ${index}_delete INSTEAD OF DELETE ON ${entriesOf(index)} BEGIN
          DELETE FROM ${index} WHERE rowid = OLD.id;
        END;
      `);
    }
  }

  /**
   * Triggers of this connection only: they call functions that exist only here, so in the file
   * they would make every other program's write fail.
   */
  private keepInStep(
    index: string,
    table: string,
    id: (row: string) => string,
    { text, words }: Source,
  ): void {
    const remove = `DELETE FROM ${index} WHERE rowid = ${id('OLD')};`;
    const add = `INSERT INTO ${index}(rowid, words, mark)
                 VALUES (${id('NEW')}, ${words('NEW')}, text_mark(${text('NEW')}));`;
    this.db.exec(`
      CREATE TEMP TRIGGER search_${table}_insert AFTER INSERT ON main.${table} BEGIN ${add} END;
      CREATE TEMP TRIGGER search_${table}_delete AFTER DELETE ON main.${table} BEGIN ${remove} END;
      CREATE TEMP TRIGGER search_${table}_update AFTER UPDATE ON main.${table} BEGIN
        ${remove} ${add}
      END;
    `);
  }

  private dropLeftovers(index: string, existing: string): void {
    this.db.exec(`DELETE FROM ${entriesOf(index)} WHERE id NOT IN (${existing});`);
  }

  /**
   * Indexes up to `limit` stored pages that are not yet, or that another program changed since.
   * Returns whether there may be more.
   */
  indexPages(limit: number): boolean {
    if (!this.available || this.hasAllPages) return false;
    let pages: Array<{ id: number; indexed: number; changed: number }>;
    let changed: typeof pages;
    // Locked before looking: another launch may be adding the same pages.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      pages = this.db
        .prepare(
          `SELECT p.rowid AS id, i.rowid IS NOT NULL AS indexed,
                  i.mark IS NOT text_mark(${PAGE_SOURCE.text('p')}) AS changed
           FROM page_texts p LEFT JOIN ${PAGE_INDEX} i ON i.rowid = p.rowid
           WHERE p.rowid > ? ORDER BY p.rowid LIMIT ?`,
        )
        .all(this.comparedTo, Math.max(limit, PAGES_COMPARED_PER_STEP)) as typeof pages;
      changed = pages.filter((page) => page.changed);
      const remove = this.db.prepare(`DELETE FROM ${entriesOf(PAGE_INDEX)} WHERE id = ?`);
      const add = this.db.prepare(
        `INSERT INTO ${PAGE_INDEX}(rowid, words, mark)
         SELECT p.rowid, ${PAGE_SOURCE.words('p')}, text_mark(${PAGE_SOURCE.text('p')})
         FROM page_texts p WHERE p.rowid = ?`,
      );
      for (const { id, indexed } of changed.slice(0, limit)) {
        if (indexed) remove.run(id);
        add.run(id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw err;
    }
    const last = changed.length > limit ? changed[limit - 1] : pages.at(-1);
    // Damage can put pages out of order, and going back to one would never end.
    if (last && last.id > this.comparedTo) this.comparedTo = last.id;
    else this.hasAllPages = true;
    return !this.hasAllPages;
  }

  /** Whether words of texts that are gone, or were changed, are still in the file of the database. */
  hasDeletedWords(): boolean {
    return this.available && SEARCH_INDEXES.some((index) => hasDeletedIn(this.db, index));
  }

  /**
   * Takes them out, in steps as in `mergeIndex`. The `-wal` file beside the database can have them,
   * like all that was deleted, until Fairuz is closed.
   */
  async forgetDeletedWords(goesOn: () => Promise<boolean>): Promise<void> {
    if (!this.available) return;
    for (const index of SEARCH_INDEXES) {
      if (!hasDeletedIn(this.db, index)) continue;
      let isStopped = false;
      await mergeIndex(this.db, index, async () => {
        isStopped = !(await goesOn());
        return !isStopped;
      });
      if (isStopped) return;
    }
  }

  /** How many stored pages of each PDF are not indexed yet. */
  waitingPages(): Map<string, number> {
    if (!this.available || this.hasAllPages) return new Map();
    const rows = this.db
      .prepare(
        `SELECT resource_id AS id, count(*) AS pages FROM page_texts
         WHERE rowid NOT IN (SELECT id FROM ${PAGE_INDEX}_docsize) GROUP BY resource_id`,
      )
      .all() as Array<{ id: string; pages: number }>;
    return new Map(rows.map(({ id, pages }) => [id, pages]));
  }

  /**
   * Rows of `page_texts` that fit the query, by row id. `among`: only these rows matter, which
   * saves ranking the pages of other projects.
   */
  pages(query: SearchQuery, among?: readonly number[]): Map<number, SearchFit> {
    return this.available
      ? this.match(PAGE_INDEX, query, among)
      : this.scan(
          `SELECT rowid AS id, page_words(content) AS words FROM page_texts
           ${among ? 'WHERE rowid IN (SELECT value FROM json_each(?))' : ''}`,
          query,
          among,
        );
  }

  /** Rows that fit the query, by row id, for each table of the item index. */
  items(query: SearchQuery): Record<ItemTable, Map<number, SearchFit>> {
    const fits = this.available
      ? this.match(ITEM_INDEX, query)
      : this.scan(
          ITEM_SOURCES.map(
            ({ table, words }, i) =>
              `SELECT t.rowid * ${MAX_SOURCES} + ${i} AS id, ${words('t')} AS words FROM ${table} t`,
          ).join(' UNION ALL '),
          query,
        );
    const found = Object.fromEntries(
      ITEM_SOURCES.map(({ table }) => [table, new Map<number, SearchFit>()]),
    ) as Record<ItemTable, Map<number, SearchFit>>;
    for (const [id, fit] of fits) {
      const source = ITEM_SOURCES[id % MAX_SOURCES];
      if (source) found[source.table].set(Math.floor(id / MAX_SOURCES), fit);
    }
    return found;
  }

  private match(
    index: string,
    query: SearchQuery,
    among?: readonly number[],
  ): Map<number, SearchFit> {
    const fits = new Map<number, SearchFit>();
    if (query.length === 0) return fits;
    // The plus keeps SQLite from looking up the rows one by one.
    const statement = this.db.prepare(
      `SELECT rowid AS id, rank FROM ${index} WHERE ${index} MATCH ?
       ${among ? 'AND +rowid IN (SELECT value FROM json_each(?))' : ''}`,
    );
    const rows = among ? [JSON.stringify(among)] : [];
    ftsQueries(query).forEach((fts, tier) => {
      for (const row of statement.all(fts, ...rows) as Array<{ id: number; rank: number }>) {
        if (!fits.has(row.id)) fits.set(row.id, { tier, rank: row.rank });
      }
    });
    return fits;
  }

  private scan(
    select: string,
    query: SearchQuery,
    among?: readonly number[],
  ): Map<number, SearchFit> {
    const fits = new Map<number, SearchFit>();
    if (query.length === 0) return fits;
    const rows = among ? [JSON.stringify(among)] : [];
    for (const row of this.db.prepare(select).iterate(...rows) as Iterable<{
      id: number;
      words: string;
    }>) {
      if (findSearchMatches(row.words, query)) fits.set(row.id, { tier: 0, rank: 0 });
    }
    return fits;
  }
}
