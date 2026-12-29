import { PreviewCard } from '@base-ui/react/preview-card';
import {
  Button,
  Icon,
  type ItemViewProps,
  openFile,
  PageLink,
  Select,
  TextLink,
  useFiles,
  useWords,
} from 'fairuz';
import {
  memo,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { carryOver } from './carry-over';
import { fileOf, lastTermBefore, letterGroups, matchingTerms, type Order } from './finding';
import {
  type Glossary,
  relinkTerms,
  sectionsOf,
  type Term,
  termFinder,
  termMarkdown,
  termName,
  termsIn,
  type TermSource,
} from './term';
import { TermDialog, withSaid } from './term-dialog';
import { type LinkTerm, Meaning, TermText } from './term-text';
import * as words from './words';

/** How a glossary was left. */
interface Look {
  order: Order;
  /** Only the terms are shown, to say what they mean before looking. */
  isHidden: boolean;
  /** The terms whose meaning was looked at since. */
  shown: ReadonlySet<string>;
}

const FRESH: Look = { order: 'book', isHidden: false, shown: new Set() };
/** By item, for as long as the window is open: a tab that is not in front is taken down. */
const looks = new Map<string, Look>();

const LIT_MS = 2200;

/** A glossary, set like the back of a good book; it knows where in it the learner is. */
export function GlossaryView({
  item: { id, projectId, title },
  data,
  readOnly,
  onChange,
  onReady,
  header,
  subtitle,
  tutor,
}: ItemViewProps<Glossary>) {
  const { say, count, language } = useWords();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [terms, setTerms] = useState(() => termsIn(data));
  const [look, setLook] = useState(() => looks.get(id) ?? FRESH);
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed).trim();
  /** What was gone to, new each time so that the same term lights up again. */
  const [lit, setLit] = useState<{ id: string } | null>(null);
  /** The term that is changed, and all of them as they were then: what is written goes by those. */
  const [editing, setEditing] = useState<{ term: Term; among: Term[] } | null>(null);

  const latest = useRef(terms);
  latest.current = terms;
  useLayoutEffect(() => {
    onReady({
      find: () => {
        field.current?.focus();
        field.current?.select();
      },
      // What they look at, and a term that is open to be changed, stay as they are.
      show: (after, before) => {
        const next = carryOver({ terms: latest.current }, before, after);
        latest.current = next.terms;
        setTerms(next.terms);
        return next;
      },
    });
    return () => onReady(null);
  }, [onReady]);

  const changeLook = (change: Partial<Look>) => setLook((before) => ({ ...before, ...change }));
  useEffect(() => {
    looks.set(id, look);
  }, [id, look]);
  function reorder(order: Order) {
    changeLook({ order });
    // To the first one, when that is under the tools.
    const list = root.current?.getBoundingClientRect();
    const tools = field.current?.getBoundingClientRect();
    if (list && tools && list.top < tools.bottom) root.current?.scrollIntoView();
  }

  const files = useFiles(projectId);
  const fileId = useMemo(() => fileOf(terms), [terms]);
  const file = files.find((one) => one.id === fileId);
  /** The page the learner is on. */
  const at = file?.page ?? null;

  const hasPages = terms.some((term) => term.source);
  // Without a page to go by, there is no order of the book.
  const order = hasPages ? look.order : 'letters';
  const found = useMemo(() => matchingTerms(terms, query), [terms, query]);
  const groups = useMemo(
    () => (order === 'book' ? sectionsOf(found) : letterGroups(found, language)),
    [found, order, language],
  );
  /** Its place in the whole list: the rows are white and grey in turn, through all groups. */
  const placeOf = useMemo(
    () => new Map(groups.flatMap((group) => group.terms).map((term, i) => [term.id, i])),
    [groups],
  );
  const lastBefore = order === 'book' && !query && at !== null ? lastTermBefore(groups, at) : null;
  const find = useMemo(() => termFinder(terms), [terms]);

  const goTo = useCallback((termId: string) => {
    setTyped('');
    setLook((before) => ({ ...before, shown: new Set(before.shown).add(termId) }));
    setLit({ id: termId });
  }, []);
  useEffect(() => {
    // Its entry is only there once the search is over.
    if (!lit || query) return;
    root.current?.querySelector(`[data-term="${CSS.escape(lit.id)}"]`)?.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    const timer = window.setTimeout(() => setLit(null), LIT_MS);
    return () => window.clearTimeout(timer);
  }, [lit, query]);

  const link = useCallback<LinkTerm>(
    (name, label) => {
      const term = find(name);
      return term ? (
        <TermLink term={term} onOpen={goTo}>
          {label}
        </TermLink>
      ) : (
        label
      );
    },
    [find, goTo],
  );
  const toggle = useCallback((termId: string) => {
    setLook((before) => {
      const shown = new Set(before.shown);
      if (!shown.delete(termId)) shown.add(termId);
      return { ...before, shown };
    });
  }, []);
  const edit = useCallback((term: Term) => setEditing({ term, among: latest.current }), []);
  const ask = useCallback((term: Term) => void tutor.sendToChat(asWords(term)), [tutor]);

  function change(next: Term[]) {
    const changed = relinkTerms([...terms, ...(editing?.among ?? [])], next);
    setTerms(changed);
    setEditing(null);
    onChange(() => ({ terms: changed }));
  }

  return (
    <div ref={root}>
      {subtitle &&
        createPortal(
          <>
            {file ? (
              <button type="button" onClick={() => openFile(file.id)}>
                <Icon name="file" size={13} />
                <bdi>{file.title}</bdi>
              </button>
            ) : null}
            <span>{count(words.terms, terms.length)}</span>
          </>,
          subtitle,
        )}
      {header && terms.length > 0
        ? createPortal(
            <>
              <label className="item-field glossary-find">
                <Icon name="search" size={15} className="shrink-0 text-tool" />
                <input
                  ref={field}
                  dir="auto"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'Escape') setTyped('');
                    const [first] = matchingTerms(terms, typed);
                    if (event.key === 'Enter' && typed.trim() && first) goTo(first.id);
                  }}
                  placeholder={say(words.findTerm)}
                  aria-label={say(words.findTerm)}
                />
                {typed ? (
                  <button
                    type="button"
                    aria-label={say(words.clearSearch)}
                    onClick={() => {
                      setTyped('');
                      field.current?.focus();
                    }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                ) : null}
              </label>
              {hasPages ? (
                <Select
                  label={say(words.order)}
                  icon="sort"
                  value={order}
                  onChange={reorder}
                  options={[
                    { value: 'book', label: say(words.asInBook) },
                    { value: 'letters', label: say(words.byLetter) },
                  ]}
                />
              ) : null}
              <Button
                variant="ghost"
                icon="hide"
                aria-pressed={look.isHidden}
                onClick={() => changeLook({ isHidden: !look.isHidden, shown: new Set() })}
              >
                {say(words.hideMeanings)}
              </Button>
            </>,
            header,
          )
        : null}

      {groups.map((group) => (
        <section key={group.title ?? ''} className="glossary-group">
          {group.title && order === 'letters' ? (
            // In the margin of its first word, on the side where that begins.
            <h2 dir="auto" className="glossary-letter">
              {group.title}
            </h2>
          ) : group.title ? (
            <h2 dir="auto" className="item-band glossary-section">
              <TermText text={group.title} />
            </h2>
          ) : null}
          <div>
            {group.terms.map((term) => (
              <div key={term.id}>
                <Entry
                  term={term}
                  link={link}
                  isEven={placeOf.get(term.id)! % 2 === 1}
                  isLit={lit?.id === term.id}
                  isHidden={look.isHidden && !look.shown.has(term.id)}
                  isHere={term.source?.page === at && term.source?.fileId === fileId}
                  onShow={look.isHidden ? toggle : undefined}
                  onAsk={ask}
                  onEdit={readOnly ? undefined : edit}
                />
                {term === lastBefore && file?.pageName ? (
                  <p className="glossary-here">
                    <span>{say(words.here, { page: file.pageName })}</span>
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ))}
      {found.length === 0 ? (
        <div className="glossary-none">
          {say(terms.length === 0 ? words.noTerms : words.noTerm)}
          {query && terms.length > 0 ? (
            <Button
              icon="chat"
              onClick={() => tutor.start(say(words.pleaseAdd, { term: query, glossary: title }))}
            >
              {say(words.askToAdd)}
            </Button>
          ) : null}
        </div>
      ) : null}

      {editing ? (
        <TermDialog
          key={editing.term.id}
          term={editing.term}
          onSave={(said) => {
            const { id } = editing.term;
            const now = terms.find((term) => term.id === id);
            if (Object.keys(said).length === 0) {
              setEditing(null);
              return;
            }
            const next = withSaid(now ?? editing.term, said);
            // The tutor can have taken it out while they wrote.
            change(now ? terms.map((term) => (term === now ? next : term)) : [...terms, next]);
          }}
          onDelete={() => change(terms.filter((term) => term.id !== editing.term.id))}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

/** For the chat, where it is called by its first line. */
const asWords = (term: Term) => `${termName(term)}\n\n${termMarkdown(term)}`;

const Page = ({ source, isHere }: { source: TermSource | undefined; isHere?: boolean }) =>
  source?.fileId ? (
    <PageLink
      fileId={source.fileId}
      page={source.page}
      passage={source.passage}
      isCurrent={isHere}
    />
  ) : null;

/** Drawn again only when something in it changed: a long glossary has hundreds beside a book. */
const Entry = memo(function Entry({
  term,
  isEven,
  isHere,
  link,
  isLit,
  isHidden,
  onShow,
  onAsk,
  onEdit,
}: {
  term: Term;
  isEven: boolean;
  /** It is from the page that the learner is on. */
  isHere: boolean;
  link: LinkTerm;
  isLit: boolean;
  isHidden: boolean;
  /** Shows or hides its meaning again, while meanings are hidden. */
  onShow?: (termId: string) => void;
  onAsk: (term: Term) => void;
  onEdit?: (term: Term) => void;
}) {
  const { say } = useWords();
  const name = (
    <span className="glossary-term">
      <TermText text={term.term} />
    </span>
  );
  return (
    <article
      // By the first words in it, which are the term.
      dir="auto"
      data-term={term.id}
      data-even={isEven || undefined}
      data-lit={isLit || undefined}
      className="item-row glossary-entry"
    >
      <h3 className="glossary-head">
        {/* The same box either way, so that a long name breaks at the same words. */}
        {onShow ? (
          <button
            type="button"
            aria-expanded={!isHidden}
            onClick={() => onShow(term.id)}
            className="glossary-name glossary-show"
          >
            {name}
          </button>
        ) : (
          <span className="glossary-name">{name}</span>
        )}
        {term.also.length > 0 ? (
          <span className="glossary-also">
            {term.also.map((other) => (
              <bdi key={other}>
                <TermText text={other} />
              </bdi>
            ))}
          </span>
        ) : null}
      </h3>
      <Meaning term={term} link={link} isHidden={isHidden} />
      <div className="glossary-end">
        {onEdit ? (
          <Button
            variant="ghost"
            icon="edit"
            aria-label={say(words.editTerm)}
            title={say(words.editTerm)}
            onClick={() => onEdit(term)}
            className="glossary-act"
          />
        ) : null}
        <Button
          variant="ghost"
          icon="chat"
          aria-label={say(words.askAbout)}
          title={say(words.askAbout)}
          onClick={() => onAsk(term)}
          className="glossary-act"
        />
        <Page source={term.source} isHere={isHere} />
      </div>
    </article>
  );
});

/** Another term, used in a text: pointing at it says what it is, and a click goes there. */
function TermLink({
  term,
  onOpen,
  children,
}: {
  term: Term;
  onOpen: (termId: string) => void;
  children: ReactNode;
}) {
  return (
    <PreviewCard.Root>
      <PreviewCard.Trigger
        delay={180}
        closeDelay={120}
        render={<TextLink onClick={() => onOpen(term.id)} className="glossary-link" />}
      >
        {children}
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner side="top" sideOffset={6} collisionPadding={12} className="z-50">
          <PreviewCard.Popup
            aria-label={termName(term)}
            data-words=""
            className="fairuz-sheet glossary-peek transition-[opacity,translate] duration-120 data-ending-style:opacity-0 data-starting-style:translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            <div dir="auto" className="flex items-baseline justify-between gap-4">
              <span className="glossary-term">
                <TermText text={term.term} />
              </span>
              <Page source={term.source} />
            </div>
            <p dir="auto" className="mt-1">
              <TermText text={term.meaning} />
            </p>
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
}
