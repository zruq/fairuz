import { PreviewCard } from '@base-ui/react/preview-card';
import type { Crop } from '@fairuz/contracts';
import {
  createContext,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { clickedLink, letSelect, pressLink } from '../../../lib/text-link.ts';
import {
  type ChatItem,
  type ItemRef,
  NOTHING_SENT,
  opens,
  type SentWith,
  useChatItems,
} from './chat-items.tsx';
import { Preview } from './preview.tsx';
import { Token } from './token.tsx';

/**
 * Holds room after a token for one punctuation mark, then gives it back. Browsers may break a line
 * right after an inline box, whatever comes next: this way a token that would leave its question
 * mark behind moves to the next line with it.
 */
function WithRoom({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="me-2.5 inline-flex max-w-full align-middle">
        {/* The direction of the sentence comes from its words, not from what a token shows. */}
        <span dir="auto" className="inline-flex max-w-full">
          {children}
        </span>
      </span>
      <span className="-ms-2.5" />
    </>
  );
}

function WithPreview({
  trigger,
  children,
  anchor,
  card,
  align = 'end',
  ...state
}: {
  trigger: ReactElement;
  children: ReactNode;
  /** What the preview opens over; the token itself when absent. */
  anchor?: RefObject<HTMLElement | null>;
  card?: RefObject<HTMLDivElement | null>;
  align?: 'start' | 'end';
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <PreviewCard.Root {...state}>
      {/* A short wait, so crossing one token on the way to another opens nothing. */}
      <PreviewCard.Trigger render={trigger} delay={180} closeDelay={160} />
      <PreviewCard.Portal>
        <PreviewCard.Positioner
          anchor={anchor}
          side="top"
          align={anchor ? 'center' : align}
          sideOffset={6}
          collisionPadding={8}
          className={`z-50 ${anchor ? 'w-(--anchor-width)' : 'w-[22rem] max-w-(--available-width)'}`}
        >
          <PreviewCard.Popup
            ref={card}
            // Its place in React is inside the message: what is clicked here is not clicked there.
            onClick={(event) => event.stopPropagation()}
            className="transition-[opacity,translate] duration-120 outline-none data-ending-style:opacity-0 data-starting-style:translate-y-1 data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            {children}
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
}

/** A token of a sent message: pointing at it previews it, clicking it opens it. */
export function SentToken({
  itemRef,
  sent,
  label,
}: {
  itemRef: ItemRef;
  sent: SentWith;
  label: string;
}) {
  const items = useChatItems();
  const { kind, id } = itemRef;
  const itemId = 'itemId' in itemRef ? itemRef.itemId : undefined;
  const text = 'text' in itemRef ? itemRef.text : undefined;
  const item = useMemo(
    () => items?.resolve({ kind, id, itemId, text } as ItemRef, sent) ?? null,
    [items, kind, id, itemId, text, sent],
  );
  if (!items || !item) return <bdi>{label}</bdi>;
  const open = () => items.open(opens(item, itemRef));
  const token = <Token item={item} label={label} />;
  return (
    <span className="select-none">
      {/* What is copied with the text around it: its name, not the parts it is drawn with. */}
      <span aria-hidden className="text-[0px] select-text">
        {label}
      </span>
      <WithRoom>
        <WithPreview
          trigger={
            // A picture has nothing to open: its preview is all of it. Nor have words from elsewhere.
            item.kind === 'image' || (item.kind === 'quote' && !item.isHere) ? (
              <span tabIndex={0} className="rounded-[5px]">
                {token}
              </span>
            ) : (
              // Named by what it shows: a passage's words, a question and how it went.
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  open();
                }}
                className="max-w-full cursor-pointer rounded-[5px]"
              >
                {token}
              </button>
            )
          }
        >
          <Preview item={item} label={label} onOpen={open} />
        </WithPreview>
      </WithRoom>
    </span>
  );
}

/** An item named in a line of Fairuz's: a word of the line, previewed and opened as a token is. */
export function NamedItem({
  item,
  itemRef,
  name,
  isLink = true,
}: {
  item: ChatItem;
  itemRef: ItemRef;
  name: string;
  /** Without an item there is nothing to open: only its preview. */
  isLink?: boolean;
}) {
  const items = useChatItems();
  const open = () => items?.open(opens(item, itemRef));
  return (
    <WithPreview
      align="start"
      trigger={
        isLink ? (
          <span
            role="link"
            tabIndex={0}
            dir="auto"
            className="chat-news-name"
            onMouseDown={letSelect}
            onClick={(event) => {
              if (clickedLink(event)) open();
            }}
            onKeyDown={pressLink}
          >
            {name}
          </span>
        ) : (
          <span tabIndex={0} dir="auto" className="chat-news-name">
            {name}
          </span>
        )
      }
    >
      <Preview item={item} label={name} onOpen={open} />
    </WithPreview>
  );
}

/** An item named in a reply: a link in its words, previewed and opened as a token is. */
export function ItemLink({
  itemRef,
  html,
  label,
}: {
  itemRef: ItemRef;
  /** Its name there, as `RichMarkdown` drew it. */
  html: string;
  label: string;
}) {
  const items = useChatItems();
  const { kind, id } = itemRef;
  const item = useMemo(
    () => items?.resolve({ kind, id } as ItemRef, NOTHING_SENT) ?? null,
    [items, kind, id],
  );
  const name = useMemo(() => ({ __html: html }), [html]);
  // One that is gone has nothing to open, so it is not a link.
  if (!items || !item || item.kind === 'unknown') {
    return <bdi dangerouslySetInnerHTML={name} />;
  }
  const open = () => items.open(opens(item, itemRef));
  return (
    <WithPreview
      trigger={
        <span
          role="link"
          tabIndex={0}
          dir="auto"
          className="fairuz-link"
          onClick={(event) => {
            // The message around it would open it once more.
            event.stopPropagation();
            if (clickedLink(event)) open();
          }}
          dangerouslySetInnerHTML={name}
        />
      }
    >
      <Preview item={item} label={label} onOpen={open} />
    </WithPreview>
  );
}

interface ComposerTokens {
  sent: SentWith;
  /** How to change whether a passage goes with its picture; undefined when it can't change. */
  onPicture: (crop: Crop) => ((picture: boolean) => void) | undefined;
  /** Previews open over the whole box, so they keep one place and width. */
  box: RefObject<HTMLElement | null>;
  /** The token whose preview is open. */
  shown: string | null;
  show: (update: (shown: string | null) => string | null) => void;
}

const ComposerTokensContext = createContext<ComposerTokens | null>(null);

/** Around a message box: turns the items in its text into tokens. */
export function ComposerTokensProvider({
  sent,
  onPicture,
  className,
  children,
}: {
  /** What the message goes out with; the same object while that is the same. */
  sent: SentWith;
  onPicture?: ComposerTokens['onPicture'];
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [shown, show] = useState<string | null>(null);
  const value = useMemo<ComposerTokens>(
    () => ({ sent, onPicture: onPicture ?? (() => undefined), box, shown, show }),
    [sent, onPicture, shown],
  );
  return (
    <ComposerTokensContext.Provider value={value}>
      <div ref={box} className={className}>
        {children}
      </div>
    </ComposerTokensContext.Provider>
  );
}

/** Whether items are drawn as tokens here: in a chat's message box, not in a note. */
export function useInMessageBox(): boolean {
  return useContext(ComposerTokensContext) !== null && useChatItems() !== null;
}

/** A token in the message box, previewed when pointed at, clicked, or reached with the arrows. */
export function ComposerToken({
  itemRef,
  label,
  selected,
  onRemove,
}: {
  itemRef: ItemRef;
  label: string;
  selected: boolean;
  onRemove: () => void;
}) {
  const items = useChatItems();
  const composer = useContext(ComposerTokensContext);
  const key = useId();
  const show = composer?.show;
  const sent = composer?.sent ?? NOTHING_SENT;
  const { kind, id } = itemRef;
  const itemId = 'itemId' in itemRef ? itemRef.itemId : undefined;
  const text = 'text' in itemRef ? itemRef.text : undefined;
  const item = useMemo(
    () => items?.resolve({ kind, id, itemId, text } as ItemRef, sent) ?? null,
    [items, kind, id, itemId, text, sent],
  );
  useEffect(() => {
    if (selected) show?.(() => key);
    else show?.((shown) => (shown === key ? null : shown));
  }, [selected, key, show]);
  // Selected, it stays open when the pointer leaves; it closes when the learner turns elsewhere.
  const card = useRef<HTMLDivElement | null>(null);
  const box = composer?.box;
  const stays = selected && composer?.shown === key;
  useEffect(() => {
    if (!stays) return;
    const leave = ({ target }: Event) => {
      if (!(target instanceof Node)) return;
      if (box?.current?.contains(target) || card.current?.contains(target)) return;
      show?.((shown) => (shown === key ? null : shown));
    };
    document.addEventListener('pointerdown', leave, true);
    document.addEventListener('focusin', leave);
    return () => {
      document.removeEventListener('pointerdown', leave, true);
      document.removeEventListener('focusin', leave);
    };
  }, [stays, box, key, show]);
  if (!items || !composer || !item) return <bdi>{label}</bdi>;
  const { shown } = composer;
  return (
    <WithRoom>
      <WithPreview
        open={shown === key}
        onOpenChange={(open) =>
          composer.show((now) => (open ? key : now === key && !selected ? null : now))
        }
        anchor={composer.box}
        card={card}
        trigger={
          <span className="inline-flex max-w-full">
            <Token item={item} label={label} active={selected || shown === key} />
          </span>
        }
      >
        <Preview
          item={item}
          label={label}
          onOpen={() => items.open(opens(item, itemRef))}
          onPicture={item.kind === 'passage' ? composer.onPicture(item.crop) : undefined}
          onRemove={onRemove}
        />
      </WithPreview>
    </WithRoom>
  );
}
