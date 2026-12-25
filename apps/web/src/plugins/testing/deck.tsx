import type { MessageDescriptor } from '@lingui/core';
import type * as Next from 'fairuz/next';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { create } from 'zustand';
import { FileIcon } from '../../components/ui/icons.tsx';
import type {
  HomeWidgetProps,
  ItemData,
  ItemTarget,
  ItemViewProps,
  Plugin,
  Tutor,
} from '../plugin.ts';

/**
 * A second kind of item, only for tests: cards as text, without a picture, and not in notes. What
 * holds for it holds for items in general, and not only for whiteboards. It also uses all of what a
 * plugin can tell the tutor and ask it, and has a widget on Projects Home that knows nothing
 * of days.
 */

/** Not with the macro: it is not for the translators. */
const words = (message: string): MessageDescriptor => ({ id: message, message });

export const DECK = { pluginId: 'flashcards', kind: 'deck' } as const;

const cardsOf = (data: ItemData | null) => (data?.cards as string[] | undefined) ?? [];

function DeckView({ data, readOnly, onChange, onReady, tutor }: ItemViewProps) {
  const [cards, setCards] = useState(() => cardsOf(data));
  const [isStudying, setIsStudying] = useState(false);
  useEffect(() => {
    onReady({});
    return () => onReady(null);
  }, [onReady]);
  const change = (next: string[]) => {
    setCards(next);
    onChange(() => ({ cards: next }));
  };
  if (isStudying) {
    return <Study cards={cards} tutor={tutor} onDone={() => setIsStudying(false)} />;
  }
  return (
    <div data-testid="deck" data-read-only={readOnly}>
      <ul>
        {cards.map((card) => (
          <li key={card}>{card}</li>
        ))}
      </ul>
      <button
        type="button"
        disabled={readOnly}
        onClick={() => change([...cards, `Card ${cards.length + 1}`])}
      >
        Add a card
      </button>
      <button type="button" disabled={readOnly} onClick={() => change(cards.slice(0, -1))}>
        Remove the last card
      </button>
      <button type="button" onClick={() => setIsStudying(true)}>
        Study
      </button>
    </div>
  );
}

/** For a kind that keeps what the learner did when a change of the tutor's goes; none here does. */
export function carryCards(data: ItemData, before: ItemData | null, after: ItemData | null) {
  const [now, was, is] = [cardsOf(data), cardsOf(before), cardsOf(after)];
  return {
    cards: [
      ...now.filter((card) => !was.includes(card) || is.includes(card)),
      ...is.filter((card) => !was.includes(card) && !now.includes(card)),
    ],
  };
}

/** One card after the other, saved as “front = back”. */
function Study({ cards, tutor, onDone }: { cards: string[]; tutor: Tutor; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [isShown, setIsShown] = useState(false);
  const [missed, setMissed] = useState<string[]>([]);
  const [verdict, setVerdict] = useState('');
  const [front = '', back = ''] = (cards[at] ?? '').split(' = ');

  useEffect(() => {
    const answer = isShown
      ? `The answer is on it: “${back}”.`
      : 'It has an answer that they have not seen yet.';
    tutor.onScreen(`Card ${at + 1} of ${cards.length}: “${front}”. ${answer}`);
    return () => tutor.onScreen(null);
  }, [tutor, at, cards, front, back, isShown]);

  const next = (knewIt: boolean) => {
    const wrong = knewIt ? missed : [...missed, front];
    if (at + 1 < cards.length) {
      setMissed(wrong);
      setAt(at + 1);
      setIsShown(false);
      return;
    }
    tutor.happened(`${cards.length} cards, ${wrong.length} wrong\n${wrong.join('\n')}`);
    onDone();
  };
  const check = async () => {
    setVerdict('');
    try {
      const question = `Is this answer to the card “${front}” right? Say yes or no.`;
      setVerdict(await tutor.ask({ question, material: 'to be, I think' }));
    } catch (error) {
      // A `DOMException` of jsdom is no `Error` of Node.
      setVerdict((error as Error).name);
    }
  };

  return (
    <div data-testid="card">
      <p>{isShown ? `${front} = ${back}` : front}</p>
      <button type="button" onClick={() => setIsShown(true)}>
        Show
      </button>
      <button type="button" onClick={() => next(true)}>
        Knew it
      </button>
      <button type="button" onClick={() => next(false)}>
        Missed it
      </button>
      <button type="button" onClick={() => tutor.start(`Explain “${front}”.`)}>
        Explain
      </button>
      <button type="button" onClick={() => void tutor.sendToChat(front)}>
        Send to chat
      </button>
      <button type="button" onClick={() => void check()}>
        Check
      </button>
      <output>{verdict}</output>
    </div>
  );
}

/** How many cards are to be gone over again, by project. */
export const useDueCards = create<Record<string, number>>(() => ({}));

/** Of the project that is pointed at, when it has any, and else of all. */
function DueCards({ projectId }: HomeWidgetProps) {
  const due = useDueCards();
  const all = Object.values(due).reduce((sum, count) => sum + count, 0);
  const count = (projectId !== null && due[projectId]) || all;
  return count > 0 ? <p>{`${count} cards to go over`}</p> : null;
}

const AddCardsSchema = z.object({
  cards: z.array(z.string().min(1)).min(1),
  itemId: z.string().optional(),
  deckTitle: z.string().optional(),
});

export const flashcards: Plugin = {
  id: DECK.pluginId,
  name: words('Decks'),
  items: {
    [DECK.kind]: {
      version: 1,
      View: DeckView,
      toMarkdown: (data) => cardsOf(data).join('\n'),
      icon: FileIcon,
      name: words('Deck'),
      plural: words('Decks'),
      create: words('New deck'),
      counted: (count) => `${count} decks`,
      defaultTitle: 'Deck',
      readable: false,
      displayTitle: ({ title }) => title,
    },
  },
  homeWidget: { View: DueCards },
  tools: {
    flashcards_add: {
      label: words('Added cards'),
      run: async (input, core) => {
        const { cards, itemId, deckTitle } = AddCardsSchema.parse(input);
        const { kind } = DECK;
        const target: ItemTarget = itemId
          ? { kind, itemId }
          : deckTitle
            ? { kind, title: deckTitle }
            : { kind, latest: true };
        await core.change(target, (data) => ({ cards: [...cardsOf(data), ...cards] }));
        return `Added ${cards.length}.`;
      },
    },
  },
};

/** The same cards, but as a kind that can be put in a note. */
export const notable: Plugin = {
  ...flashcards,
  items: {
    deck: {
      ...flashcards.items!.deck!,
      View: (props) => (
        <>
          {props.controls}
          <DeckView {...props} />
        </>
      ),
      isEmpty: ({ cards }) => (cards as string[]).length === 0,
      inNote: {
        label: { id: 'Cards', message: 'Cards' },
        hint: { id: 'Cards', message: 'Cards' },
        keywords: 'cards',
        defaultTitle: 'Cards',
        minWidth: 400,
      },
    },
  },
};

/**
 * Cards of what the learner marked and gets wrong: a word that they highlighted in the sentence
 * around it, a passage as it is, and what is to be known by heart. Scans without words have none.
 */
export async function cardsOfRecord(next: typeof Next, projectId: string): Promise<string[]> {
  const marked = (await next.getHighlightsWithText(projectId)).filter(({ text }) => text);
  const ofHighlights = await Promise.all(
    marked.map(async ({ text, fileId, page }) => {
      if (/\s/.test(text)) return text;
      const [there] = await next.getPageTexts(fileId, [page]);
      const sentence = there?.text.split(/(?<=[.!?])\s+/).find((one) => one.includes(text));
      return sentence ? `${sentence.replace(text, '…')} = ${text}` : text;
    }),
  );
  const ofMistakes = (await next.getMistakes(projectId)).flatMap(({ points }) =>
    points.flatMap(({ byHeart }) =>
      byHeart?.answer ? [`${byHeart.question} = ${byHeart.answer}`] : [],
    ),
  );
  return [...ofHighlights, ...ofMistakes];
}
