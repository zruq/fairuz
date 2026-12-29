import { Dialog } from '@base-ui/react/dialog';
import { ph, plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  findSearchMatches,
  parseSearchQuery,
  SEARCH_LIST_MAX,
  SEARCH_PDF_PAGES_MAX,
  SEARCH_QUERY_MAX_CHARS,
  type RecentItem,
  type SearchItemHit,
  type SearchQuery,
  type StepTargetKind,
} from '@fairuz/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { itemDisplayTitle, noteDisplayTitle } from '../lib/default-titles.ts';
import { isolate } from '../lib/isolate.ts';
import { MENTION_KIND_LABELS, noteLabel, PRIMITIVE_LABELS, workLabel } from '../lib/labels.ts';
import { usePageNames } from '../lib/page-names.ts';
import { entersNow, isQuestion, resultCount, typedPage, wordList } from '../lib/search-palette.ts';
import { MOD } from '../lib/shortcuts.ts';
import { chatDisplayTitle } from '../lib/side-chat.ts';
import type { ItemKind } from '../plugins/plugin.ts';
import { itemKind } from '../plugins/plugins.ts';
import { usePluginItemsData } from '../state/plugin-items.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { useShownMatch } from '../state/shown-match.ts';
import { type StudyAid, useStudyAids } from '../state/use-study-aids.ts';
import {
  useArtifactsData,
  useNotePagesData,
  usePdfPageHits,
  useProjectSearch,
  useProjectsData,
  useRecentItems,
  useResourcesData,
  useThreadsData,
} from '../state/use-workbench-data.ts';
import { useChatPlacement, useTabActions } from '../state/use-workbench-tabs.ts';
import { tabKey, useProjectTabs, visibleTabKeys } from '../state/workbench-tabs.ts';
import { useWorkbenchStore } from '../state/workbench-store.ts';
import { artifactIcon, noteIcon, PRIMITIVE_ICONS, studyAidIcon } from './primitive-icons.ts';
import {
  BookIcon,
  ChatIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileIcon,
  GlobeIcon,
  HighlightIcon,
  NoteIcon,
  NuqtaIcon,
  SearchIcon,
} from './ui/icons.tsx';

const ICON_SIZE = 15;
/** Shown of a list before "Show all". */
const FIRST_ROWS = 5;
const FIRST_RECENT = 6;

const KIND_ICONS: Record<Exclude<StepTargetKind, 'plugin_item'> | 'highlight', typeof FileIcon> = {
  pdf: FileIcon,
  note: NoteIcon,
  highlight: HighlightIcon,
  chat: ChatIcon,
  artifact: NoteIcon,
};

interface PaletteRow {
  key: string;
  icon: ItemKind['icon'];
  /** Read out with the row, where the icon says something the text does not. */
  iconLabel?: string;
  title: string;
  /** Text under the title. */
  detail?: string | null;
  /** The PDF it is in, where there are several. */
  source?: string;
  page?: string;
  /** A page of a PDF: its number leads, and its text is the row. */
  isPage?: boolean;
  accent?: boolean;
  /** Does not depend on what the search finds. */
  ready?: boolean;
  /**
   * `result`: closes the palette, which reopens on the same search. `list`: changes the list and
   * leaves the palette open.
   */
  opens?: 'result' | 'list';
  run: () => void;
}

interface PaletteGroup {
  key: string;
  heading?: string;
  /** At the end of the heading. */
  count?: string;
  rows: PaletteRow[];
}

interface RememberedSearch {
  projectId: string;
  text: string;
  selected: string;
  expanded: readonly string[];
}

/** The last search a result was opened from, for this window: reopening goes on to the next one. */
let remembered: RememberedSearch | null = null;

/** "Search or ask" (Ctrl/Cmd+K). */
export function SearchPalette({
  open,
  words = null,
  onClose,
  openedFrom,
}: {
  open: boolean;
  /** What to look for, when something asked for the search. It can be looked up on the web too. */
  words?: string | null;
  onClose: () => void;
  /** What had the caret before: it goes back there, or nowhere when nothing had it. */
  openedFrom: RefObject<HTMLElement | null>;
}) {
  const { t } = useLingui();
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** A new chat takes the caret instead. */
  const focusMoves = useRef(false);
  useEffect(() => {
    if (open) focusMoves.current = false;
  }, [open]);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-scrim" />
        <Dialog.Popup
          aria-label={t`Search or ask`}
          initialFocus={inputRef}
          finalFocus={() => (focusMoves.current ? false : (openedFrom.current ?? false))}
          className="fixed inset-x-4 top-[12vh] z-50 mx-auto fairuz-sheet is-dialog flex max-h-[76vh] max-w-2xl flex-col overflow-hidden"
        >
          <PaletteBody
            inputRef={inputRef}
            words={words}
            onClose={(movesFocus) => {
              focusMoves.current = movesFocus;
              onClose();
            }}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PaletteBody({
  inputRef,
  words,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  words: string | null;
  onClose: (movesFocus: boolean) => void;
}) {
  const { t } = useLingui();
  const pages = usePageNames();
  const navigate = useNavigate();
  const projectId = useSearch({ from: '__root__', select: (s) => s.projectId });
  const readerPdf = useSearch({ from: '__root__', select: (s) => s.resourceId });
  const readerPage = useSearch({ from: '__root__', select: (s) => s.page });

  const [last] = useState(() =>
    words === null && remembered?.projectId === projectId ? remembered : null,
  );
  const [typed, setTyped] = useState(words ?? last?.text ?? '');
  /** The row the learner moved to; the first one until they do. */
  const [selected, setSelected] = useState<string | null>(last?.selected ?? null);
  const [expanded, setExpanded] = useState<readonly string[]>(last?.expanded ?? []);
  /** Enter was pressed on this text before its results came. */
  const [entered, setEntered] = useState<string | null>(null);
  const listId = useId();
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // Only opening a result remembers the search: closing the palette is being done with it.
  useEffect(() => {
    remembered = null;
    inputRef.current?.select();
  }, [inputRef]);

  const text = typed.trim();
  const query = text.slice(0, SEARCH_QUERY_MAX_CHARS);
  const parsed = useMemo(() => parseSearchQuery(query), [query]);

  const { projects } = useProjectsData();
  const { resources } = useResourcesData(projectId);
  const { threads } = useThreadsData(projectId);
  const { notePages } = useNotePagesData(projectId);
  const { items } = usePluginItemsData(projectId);
  const { artifacts } = useArtifactsData(projectId);
  const { result, isCurrent, isError } = useProjectSearch(projectId, query);
  const allPages = usePdfPageHits(
    projectId,
    expanded.filter((key) => resources.some((r) => r.id === key)),
    query,
  );
  const recentItems = useRecentItems(projectId);
  const studyAids = useStudyAids();

  const tabActions = useTabActions();
  const tabs = useProjectTabs(projectId);
  const { chat, inTab } = useChatPlacement();
  const openCrop = useReaderFocus((s) => s.openCrop);
  const showPageMatches = useReaderFocus((s) => s.showMatches);
  const showTextMatch = useShownMatch((s) => s.show);
  const requestNewChat = useWorkbenchStore((s) => s.requestNewChat);

  const pdfTitle = (resourceId: string) => resources.find((r) => r.id === resourceId)?.title ?? '';
  /** Names the PDF where there are several to tell apart. */
  const inPdf = (resourceId: string) => (resources.length > 1 ? pdfTitle(resourceId) : undefined);
  const pageLabel = (resourceId: string, pageNum: number) =>
    t({
      message: `p. ${ph({ page: pages.name(resourceId, pageNum) })}`,
      comment: 'Short page reference in search results',
    });

  function openPage(resourceId: string, page: number) {
    showPageMatches(resourceId, page, query);
    tabActions.open({ kind: 'pdf', id: resourceId }, { page });
  }

  function openChat(id: string) {
    const thread = threads.find((th) => th.id === id);
    if (thread) tabActions.openChat(thread);
  }

  function itemTitle(kind: SearchItemHit['kind'] | StepTargetKind, id: string, stored: string) {
    if (kind === 'chat') {
      const thread = threads.find((th) => th.id === id);
      return thread ? chatDisplayTitle(thread) : stored;
    }
    if (kind === 'note') {
      const note = notePages.find((n) => n.id === id);
      return note ? noteDisplayTitle(note) : stored;
    }
    if (kind === 'plugin_item') {
      const item = items.find((i) => i.id === id);
      return item ? itemDisplayTitle(item) : stored;
    }
    return kind === 'artifact' ? (artifacts.find((a) => a.id === id)?.title ?? stored) : stored;
  }

  /** A selected area can be a picture, with no text to show. */
  function highlightTitle({ title, resourceId, pageNum }: SearchItemHit) {
    if (title || !resourceId || !pageNum) return title;
    return t`Area of page ${ph({ page: pages.name(resourceId, pageNum) })}`;
  }

  const itemIcon = ({
    kind,
    id,
    primitive,
    plugin,
  }: Pick<SearchItemHit | RecentItem, 'kind' | 'id' | 'primitive' | 'plugin'>): Pick<
    PaletteRow,
    'icon' | 'iconLabel'
  > => {
    const saved = primitive && artifacts.find((artifact) => artifact.id === id);
    if (saved) return { icon: artifactIcon(saved), iconLabel: t(workLabel(saved)) };
    if (primitive) {
      return { icon: PRIMITIVE_ICONS[primitive], iconLabel: t(PRIMITIVE_LABELS[primitive]) };
    }
    if (kind === 'plugin_item') {
      const of = plugin && itemKind(plugin);
      return of ? { icon: of.icon, iconLabel: t(of.name) } : { icon: FileIcon };
    }
    const note = kind === 'note' && notePages.find((one) => one.id === id);
    if (note) return { icon: noteIcon(note), iconLabel: t(noteLabel(note)) };
    const label =
      kind === 'highlight'
        ? t({ message: 'Highlight', context: 'noun' })
        : t(MENTION_KIND_LABELS[kind]);
    return { icon: KIND_ICONS[kind], iconLabel: label };
  };

  /** Puts something in a new chat, which is brought up for it. */
  function startChat(request: Parameters<typeof requestNewChat>[0]) {
    requestNewChat(request);
    tabActions.newChat();
  }

  const askRow: PaletteRow | null =
    projectId && text
      ? {
          key: 'ask',
          icon: NuqtaIcon,
          accent: true,
          // What is not a question may still be found: Enter waits for that.
          ready: isQuestion(text),
          title: t({
            message: `Ask: “${ph({ question: isolate(text) })}”`,
            comment: 'question is what the learner typed; use your language’s quotation marks',
          }),
          run: () => startChat({ kind: 'ask', projectId, question: text }),
        }
      : null;

  /** In the learner’s own browser: nothing of the web is opened in here. */
  const webRow: PaletteRow = {
    key: 'web',
    icon: GlobeIcon,
    title: t({
      message: `Search the web for “${ph({ words: isolate(text) })}”`,
      comment: 'Opens a web search in the browser; use your language’s quotation marks',
    }),
    run: () => {
      const url = `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    },
  };

  function pageRows(): PaletteRow[] {
    const resource =
      resources.find((r) => r.id === readerPdf) ?? (resources.length === 1 ? resources[0] : null);
    if (!resource) return [];
    const words = [
      'p',
      'page',
      ...wordList(
        t({
          message: 'p, page',
          comment:
            'Words that can be typed before a page number in search (“page 89”), separated by commas',
        }),
      ),
    ];
    const pdf = {
      labels: pages.labels(resource.id),
      pageCount: resource.pageCount,
      currentPage: readerPage,
    };
    const page = typedPage(text, pdf, words);
    if (page === null) return [];
    return [
      {
        key: `go:${page}`,
        icon: ChevronRightIcon,
        ready: true,
        title: t`Go to page ${ph({ page: pages.name(resource.id, page) })}`,
        source: inPdf(resource.id),
        run: () => tabActions.open({ kind: 'pdf', id: resource.id }, { page }),
      },
    ];
  }

  function projectRows(): PaletteRow[] {
    return projects
      .filter((p) => p.id !== projectId && (!text || findSearchMatches(p.name, parsed)))
      .slice(0, projectId ? FIRST_ROWS : undefined)
      .map((project) => ({
        key: `project:${project.id}`,
        icon: BookIcon,
        ready: !projectId,
        title: project.name,
        run: () =>
          void navigate({
            to: '/',
            search: () => ({
              projectId: project.id,
              resourceId: undefined,
              threadId: undefined,
              draftThread: false,
              artifactId: undefined,
              itemId: undefined,
              page: 1,
            }),
          }),
      }));
  }

  const studyAidRows = (aids: readonly StudyAid[]): PaletteRow[] =>
    aids.map((aid) => ({
      key: `aid:${aid.skillId}`,
      icon: studyAidIcon(aid),
      title: aid.label,
      source: aid.from,
      run: () => {
        const { skillId, message } = aid;
        if (projectId) startChat({ kind: 'study_aid', projectId, skillId, message });
      },
    }));

  /** The first rows of a list, and one that shows the rest. */
  function shortened(key: string, rows: PaletteRow[]): PaletteRow[] {
    if (rows.length <= FIRST_ROWS + 1 || expanded.includes(key)) return rows;
    return [
      ...rows.slice(0, FIRST_ROWS),
      {
        key: `more:${key}`,
        icon: ChevronDownIcon,
        title:
          rows.length >= SEARCH_LIST_MAX
            ? t({
                message: `Show the best ${ph({ count: rows.length })}`,
                comment:
                  'Shows the rest of a list of search results, which stops at {count}, such as 50',
              })
            : t({
                message: `Show all ${ph({ total: rows.length })}`,
                comment:
                  'Shows the rest of a list of search results; {total} is how many there are',
              }),
        opens: 'list',
        run: () => {
          setExpanded((keys) => [...keys, key]);
          setSelected(rows[FIRST_ROWS]?.key ?? null);
        },
      },
    ];
  }

  function resultGroups(): PaletteGroup[] {
    if (!result) return [];
    const pdfRows = result.pdfs.map((id): PaletteRow => ({
      key: `pdf:${id}`,
      icon: FileIcon,
      iconLabel: t(MENTION_KIND_LABELS.pdf),
      title: pdfTitle(id),
      opens: 'result',
      run: () => tabActions.open({ kind: 'pdf', id }),
    }));
    const contentsRows = result.contents.map(({ resourceId, pageNum, title }, i): PaletteRow => ({
      key: `contents:${i}`,
      icon: BookIcon,
      title,
      source: inPdf(resourceId),
      page: pageLabel(resourceId, pageNum),
      opens: 'result',
      run: () => openPage(resourceId, pageNum),
    }));
    const pageGroups = result.pages.map(({ resourceId, total, hits }): PaletteGroup => {
      const all = expanded.includes(resourceId) ? allPages.hits.get(resourceId) : undefined;
      const retry = allPages.retries.get(resourceId);
      const rows = (all?.hits ?? hits).map(({ pageNum, excerpt }): PaletteRow => ({
        key: `page:${resourceId}:${pageNum}`,
        icon: FileIcon,
        page: pageLabel(resourceId, pageNum),
        isPage: true,
        title: excerpt,
        opens: 'result',
        run: () => openPage(resourceId, pageNum),
      }));
      if (!all && total > hits.length) {
        rows.push({
          key: `more:${resourceId}`,
          icon: ChevronDownIcon,
          title: retry
            ? t`Search is not working. Try again.`
            : total > SEARCH_PDF_PAGES_MAX
              ? t({
                  message: `Show the best ${ph({ count: SEARCH_PDF_PAGES_MAX })} pages`,
                  comment: 'Search results: {count} is a large number, such as 300',
                })
              : t({
                  message: plural(total, { one: 'Show # page', other: 'Show all # pages' }),
                  comment: 'Search results in one PDF',
                }),
          opens: 'list',
          run: () => {
            setSelected(`more:${resourceId}`);
            if (retry) retry();
            else if (!expanded.includes(resourceId)) setExpanded([...expanded, resourceId]);
          },
        });
      }
      return {
        key: `pages:${resourceId}`,
        heading: pdfTitle(resourceId),
        count: t({
          message: plural(total, { one: '# page', other: '# pages' }),
          comment: 'How many pages of a PDF fit the search',
        }),
        rows,
      };
    });
    const itemRows = result.items.map((hit): PaletteRow => {
      const { kind, id, excerpt, messageId, resourceId, pageNum } = hit;
      return {
        key: `${kind}:${id}`,
        ...itemIcon(hit),
        title: kind === 'highlight' ? highlightTitle(hit) : itemTitle(kind, id, hit.title),
        detail: excerpt,
        source: resourceId ? inPdf(resourceId) : undefined,
        // An untitled area already says its page.
        page: resourceId && pageNum && hit.title ? pageLabel(resourceId, pageNum) : undefined,
        opens: 'result',
        run: () => {
          if (kind === 'highlight') {
            if (!resourceId || !pageNum) return;
            openCrop(id);
            tabActions.open({ kind: 'pdf', id: resourceId }, { page: pageNum });
            return;
          }
          if (kind === 'chat') {
            if (messageId) showTextMatch({ kind, id, messageId, query });
            openChat(id);
            return;
          }
          if (kind === 'note' && excerpt) showTextMatch({ kind, id, messageId: null, query });
          tabActions.open({ kind, id });
        },
      };
    });
    return [
      { key: 'pdfs', rows: pdfRows },
      {
        key: 'contents',
        heading: t({ message: 'Contents', context: 'PDF table of contents' }),
        rows: shortened('contents', contentsRows),
      },
      ...pageGroups,
      { key: 'items', heading: t`Your notes and chats`, rows: shortened('items', itemRows) },
    ];
  }

  function recentRows(): PaletteRow[] {
    const onScreen = new Set(visibleTabKeys(tabs));
    if (!inTab) onScreen.add(tabKey(chat));
    return recentItems
      .filter(({ kind, id }) => !onScreen.has(tabKey({ kind, id })))
      .slice(0, FIRST_RECENT)
      .map(({ kind, id, title, pageNum, primitive, plugin }) => ({
        key: `recent:${kind}:${id}`,
        ...itemIcon({ kind, id, primitive, plugin }),
        title: itemTitle(kind, id, title),
        page: pageNum ? pageLabel(id, pageNum) : undefined,
        run: () => {
          if (kind === 'chat') openChat(id);
          else {
            tabActions.open({ kind, id }, pageNum ? { page: pageNum } : undefined);
          }
        },
      }));
  }

  function listGroups(): PaletteGroup[] {
    if (!projectId) return [{ key: 'projects', heading: t`Projects`, rows: projectRows() }];
    if (!text) {
      return [
        {
          key: 'recent',
          heading: t({ message: 'Recent', context: 'items worked on lately' }),
          rows: recentRows(),
        },
        {
          key: 'aids',
          heading: t({ message: 'Ask for', context: 'title of a list: a plan, a glossary' }),
          rows: studyAidRows(studyAids.suggested),
        },
      ];
    }
    const named = studyAids.all.filter(({ label, keywords }) =>
      findSearchMatches(`${label} ${keywords}`, parsed),
    );
    return [
      { key: 'go', rows: pageRows() },
      ...resultGroups(),
      { key: 'web', rows: words === null ? [] : [webRow] },
      {
        key: 'aids',
        heading: t({ message: 'Ask for', context: 'title of a list: a plan, a glossary' }),
        rows: studyAidRows(named),
      },
      { key: 'projects', heading: t`Other projects`, rows: projectRows() },
    ];
  }

  const groups = listGroups().filter((group) => group.rows.length > 0);
  // Asking comes first for a question, or when there is nothing else; else it stays at the foot.
  const asksFirst = isQuestion(text) || (result !== undefined && groups.length === 0);
  if (askRow && asksFirst) groups.unshift({ key: 'ask', rows: [askRow] });
  const footRow = askRow && !asksFirst ? askRow : null;
  const rows = [...groups.flatMap((group) => group.rows), ...(footRow ? [footRow] : [])];
  const current =
    rows.find((row) => row.key === selected) ??
    // The row that showed all pages gives way to the first of them.
    (selected?.startsWith('more:')
      ? groups.find((group) => group.key === `pages:${selected.slice('more:'.length)}`)?.rows[0]
      : undefined) ??
    rows[0] ??
    null;
  const rowId = (key: string) => `${listId}-${key}`;
  const currentKey = current?.key ?? null;

  /** Scrolls only for the keyboard: under a moving pointer the list stays still. */
  const followSelection = useRef(true);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !currentKey || !followSelection.current) return;
    if (currentKey === rows[0]?.key) scroller.scrollTop = 0;
    else document.getElementById(rowId(currentKey))?.scrollIntoView({ block: 'nearest' });
    // Follows the selection and the rows around it, not every render.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, rows.length]);

  function runRow(row: PaletteRow) {
    followSelection.current = true;
    if (row.opens === 'list') {
      row.run();
      return;
    }
    if (row.opens === 'result' && projectId) {
      remembered = { projectId, text, selected: row.key, expanded };
    }
    row.run();
    onClose(row.key === 'ask' || row.key.startsWith('aid:'));
  }

  function step(by: 1 | -1) {
    if (rows.length === 0) return;
    followSelection.current = true;
    const at = rows.findIndex((row) => row.key === currentKey);
    setSelected(rows[(at + by + rows.length) % rows.length]?.key ?? null);
  }

  // Which row is first, or was opened last time, is only known once the results are in.
  const settled = !projectId || !text || isError || (isCurrent && !allPages.isPending);
  useEffect(() => {
    if (entered === null || !settled) return;
    setEntered(null);
    // Nothing fits after all: asking the tutor instead is for the learner to decide.
    if (entered === text && current && current.key !== 'ask') runRow(current);
    // `runRow` reads the latest rows when it runs.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [entered, settled, text]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Keys that pick a word in an input method (Japanese, Chinese…) are not for the list.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      step(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        if (askRow) runRow(askRow);
      } else if (current && entersNow(current, { settled, selected })) {
        runRow(current);
      } else {
        setEntered(text);
      }
    }
  }

  const notes = text && projectId ? searchNotes() : [];
  function searchNotes(): string[] {
    if (isError) return [t`Search is not working. Try again.`];
    const lines: string[] = [];
    const scans = (result?.unsearchable ?? []).filter((pdf) => pdf.withoutText > 0);
    const broken = (result?.unsearchable ?? []).filter((pdf) => pdf.notReadable > 0);
    const scanned = scans.reduce((sum, pdf) => sum + pdf.withoutText, 0);
    const unreadable = broken.reduce((sum, pdf) => sum + pdf.notReadable, 0);
    const waiting = (result?.unsearchable ?? []).reduce((sum, pdf) => sum + pdf.notReadYet, 0);
    if (scans.length === 1) {
      const title = isolate(pdfTitle(scans[0]!.resourceId));
      lines.push(
        t({
          message: plural(scanned, {
            one: `# page of ${ph({ title })} is a scan and can’t be searched.`,
            other: `# pages of ${ph({ title })} are scans and can’t be searched.`,
          }),
          comment: 'Under search results; {title} is the name of a PDF',
        }),
      );
    } else if (scans.length > 1) {
      lines.push(
        t({
          message: plural(scanned, {
            one: '# page is a scan and can’t be searched.',
            other: '# pages are scans and can’t be searched.',
          }),
          comment: 'Under search results: pages in several PDFs',
        }),
      );
    }
    if (broken.length === 1) {
      const title = isolate(pdfTitle(broken[0]!.resourceId));
      lines.push(
        t({
          message: plural(unreadable, {
            one: `# page of ${ph({ title })} couldn’t be read and can’t be searched.`,
            other: `# pages of ${ph({ title })} couldn’t be read and can’t be searched.`,
          }),
          comment:
            'Under search results: the file of the PDF called {title} is missing, changed or damaged',
        }),
      );
    } else if (broken.length > 1) {
      lines.push(
        t({
          message: plural(unreadable, {
            one: '# page couldn’t be read and can’t be searched.',
            other: '# pages couldn’t be read and can’t be searched.',
          }),
          comment:
            'Under search results: pages in several PDFs whose files are missing, changed or damaged',
        }),
      );
    }
    if (waiting > 0) {
      lines.push(
        t({
          message: plural(waiting, {
            one: '# page is still being read.',
            other: '# pages are still being read.',
          }),
          comment: 'Under search results: pages of a PDF just added, not searchable yet',
        }),
      );
    }
    return lines;
  }

  /** How many results there are, for a screen reader: the list itself does not say. */
  function countNote(): string | null {
    if (!result || isError) return null;
    const others = groups
      .filter(({ key }) => key === 'go' || key === 'aids' || key === 'projects')
      .reduce((sum, group) => sum + group.rows.length, 0);
    const { count, isAll } = resultCount(result, others);
    if (count === 0) return t`No results`;
    return isAll
      ? t({
          message: plural(count, { one: '# result', other: '# results' }),
          comment: 'Read out by screen readers when a search is done',
        })
      : t({
          message: plural(count, { one: 'At least # result', other: 'At least # results' }),
          comment: 'Read out by screen readers when a search is done and found more than it lists',
        });
  }

  const hasList = groups.length > 0 || notes.length > 0;
  const renderRow = (row: PaletteRow) => (
    <PaletteRowView
      key={row.key}
      id={rowId(row.key)}
      row={row}
      query={parsed}
      selected={row === current}
      onPoint={() => {
        followSelection.current = false;
        setSelected(row.key);
      }}
      onPick={() => runRow(row)}
    />
  );

  return (
    <>
      <div className="flex shrink-0 items-center gap-2.5 px-4">
        <SearchIcon size={16} className="shrink-0 text-stone-500" />
        <input
          ref={inputRef}
          dir="auto"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={currentKey ? rowId(currentKey) : undefined}
          aria-label={projectId ? t`Search or ask` : t`Find a project`}
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setSelected(null);
            setExpanded([]);
            setEntered(null);
            followSelection.current = true;
          }}
          onKeyDown={onKeyDown}
          placeholder={projectId ? t`Search or ask` : t`Find a project`}
          className="h-13 min-w-0 flex-1 bg-transparent text-base text-stone-900 outline-none placeholder:text-stone-500"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={t({ message: 'Results', context: 'search' })}
        className="flex min-h-0 flex-col"
      >
        {hasList ? (
          <div
            ref={scrollerRef}
            role="presentation"
            className="min-h-0 flex-1 overflow-y-auto border-t border-stone-200 p-2"
          >
            {groups.map((group) => (
              <div
                key={group.key}
                role="group"
                aria-labelledby={group.heading ? `${listId}-${group.key}-heading` : undefined}
                className="not-first:mt-2"
              >
                {group.heading ? (
                  <div
                    id={`${listId}-${group.key}-heading`}
                    role="presentation"
                    className="flex items-baseline gap-3 px-3 pt-1 pb-1 text-2xs text-stone-600"
                  >
                    <span dir="auto" className="min-w-0 flex-1 truncate">
                      {group.heading}
                    </span>
                    {group.count ? <span className="shrink-0">{group.count}</span> : null}
                  </div>
                ) : null}
                {group.rows.map(renderRow)}
              </div>
            ))}
            {notes.length > 0 ? (
              // Read out below: a list of options holds nothing else.
              <div aria-hidden className="space-y-1 px-3 py-2 text-xs text-stone-500">
                {notes.map((note) => (
                  <p key={note} dir="auto">
                    {note}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {footRow ? (
          <div role="presentation" className="shrink-0 border-t border-stone-200 p-2">
            {renderRow(footRow)}
          </div>
        ) : null}
      </div>
      <div role="status" className="sr-only">
        {text && projectId && settled
          ? [countNote(), ...notes].map((line) => (line ? <p key={line}>{line}</p> : null))
          : null}
      </div>
    </>
  );
}

function PaletteRowView({
  id,
  row,
  query,
  selected,
  onPoint,
  onPick,
}: {
  id: string;
  row: PaletteRow;
  query: SearchQuery;
  selected: boolean;
  onPoint: () => void;
  onPick: () => void;
}) {
  const { icon: Icon } = row;
  // What the learner typed is all of an Ask row, and none of the rows that only change the list.
  const marks = row.key !== 'ask' && row.opens !== 'list' && !row.key.startsWith('go:');
  const show = (text: string) => (marks ? <Marked text={text} query={query} /> : text);
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      // Not `onMouseEnter`: rows that scroll under a still pointer are not pointed at.
      onMouseMove={selected ? undefined : onPoint}
      // Keeps the caret in the field.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
      data-highlighted={selected || undefined}
      className="fairuz-row min-h-8 items-baseline gap-3 px-3 py-1.5"
    >
      {row.isPage ? (
        <span className="w-14 shrink-0 truncate text-xs text-stone-500">{row.page}</span>
      ) : (
        <span className="shrink-0 self-start pt-0.5">
          <Icon
            size={ICON_SIZE}
            className={row.accent ? 'text-nuqta' : 'text-tool'}
            {...(row.iconLabel ? { 'aria-hidden': false, 'aria-label': row.iconLabel } : {})}
          />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span
          dir="auto"
          className={
            row.isPage
              ? 'line-clamp-2 text-stone-700'
              : row.detail
                ? 'block truncate'
                : 'line-clamp-2'
          }
        >
          {show(row.title)}
        </span>
        {row.detail ? (
          <span dir="auto" className="line-clamp-2 text-xs text-stone-500">
            {show(row.detail)}
          </span>
        ) : null}
      </span>
      {row.source ? (
        <span dir="auto" className="max-w-48 min-w-0 truncate text-xs text-stone-500">
          {row.source}
        </span>
      ) : null}
      {row.page && !row.isPage ? (
        <span className="shrink-0 text-xs text-stone-500">{row.page}</span>
      ) : null}
      {row.key === 'ask' ? (
        <kbd className="shrink-0 font-sans text-2xs text-stone-500">{MOD}Enter</kbd>
      ) : null}
    </div>
  );
}

/** Text with what fits the search standing out. */
function Marked({ text, query }: { text: string; query: SearchQuery }) {
  const matches = useMemo(() => findSearchMatches(text, query), [text, query]);
  if (!matches) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { start, end } of matches.ranges) {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark key={start} className="rounded-xs bg-found text-inherit">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  }
  parts.push(text.slice(at));
  return parts;
}
