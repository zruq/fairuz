import type { ImageMetadata } from 'astro';
import quixote7 from '../pictures/quixote-7.jpg';
import quixote9 from '../pictures/quixote-9.jpg';
import quixote12 from '../pictures/quixote-12.jpg';

/** A page with a marked passage, in shares of the page. Measured from the print once. */
interface Marked {
  scan: ImageMetadata;
  /** Its words. */
  text: string;
  /** Each line of it: its top, and where it starts and ends. */
  lines: [top: number, from: number, to: number][];
}

/** From one line of print to the next. */
const LINE = 0.0207;

export const MARKED: Marked[] = [
  {
    scan: quixote7,
    text: 'taking that which his horse chose, for in this he believed lay the essence of adventures.',
    lines: [
      [0.791, 0.073, 0.92],
      [0.8117, 0.073, 0.426],
    ],
  },
  {
    scan: quixote9,
    text: 'a drove of pigs (for, without any apology, that is what they are called)',
    lines: [
      [0.7146, 0.626, 0.924],
      [0.7352, 0.081, 0.753],
    ],
  },
  {
    scan: quixote12,
    text: 'for it is all one to me whether I am given eight reals in small change or a piece of eight',
    lines: [
      [0.6721, 0.055, 0.901],
      [0.6928, 0.055, 0.511],
    ],
  },
];

const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
const topOf = ({ lines }: Marked) => lines[0]![0];
/** The lower edge of the passage. */
const endOf = ({ lines }: Marked) => lines.at(-1)![0] + LINE;

/** Around all of its lines, over the whole width of the page. */
export const boxOf = (marked: Marked) => ({
  top: percent(topOf(marked)),
  height: percent(endOf(marked) - topOf(marked)),
});

/** Each line in that box. */
export function linesOf(marked: Marked) {
  const height = endOf(marked) - topOf(marked);
  return marked.lines.map(([top, from, to]) => ({
    top: percent((top - topOf(marked)) / height),
    height: percent(LINE / height),
    left: percent(from),
    width: percent(to - from),
  }));
}

/**
 * The paragraphs that each of them stands in, and the first words of the page that begins there. The
 * first page of the site shows them as text, like an e-book.
 */
const AROUND: { paragraphs: string[]; turns: [page: string, words: string] }[] = [
  {
    paragraphs: [
      'These preliminaries settled, he did not care to put off any longer the execution of his design, urged on to it by the thought of all the world was losing by his delay, seeing what wrongs he intended to right, grievances to redress, injustices to repair, abuses to remove, and duties to discharge. So, without giving notice of his intention to any one, and without anybody seeing him, one morning before the dawning of the day (which was one of the hottest of the month of July) he donned his suit of armor, mounted Rocinante with his patched-up helmet on, braced his buckler, took his lance, and by the back door of the yard sallied forth upon the plain in the highest contentment and satisfaction at seeing with what ease he had made a beginning with his grand purpose. But scarcely did he find himself upon the open plain, when a terrible thought struck him, one all but enough to make him abandon the enterprise at the very outset. It occurred to him that he had not been dubbed a knight, and that according to the law of chivalry he neither could nor ought to bear arms against any knight; and that even if he had been, still he ought, as a novice knight, to wear white armor, without a device upon the shield until by his prowess he had earned one. These reflections made him waver in his purpose, but his craze being stronger than any reasoning he made up his mind to have himself dubbed a knight by the first one he came across, following the example of others in the same case, as he had read in the books that brought him to this pass. As for white armor, he resolved, on the first opportunity, to scour his until it was whiter than an ermine; and so comforting himself he pursued his way, taking that which his horse chose, for in this he believed lay the essence of adventures.',
      'Thus setting out, our new-fledged adventurer paced along, talking to himself and saying, “Who knows but that in time to come, when the veracious history of my famous deeds is made known, the sage who writes it, when he has to set forth my first sally in the early morning, will do it after this fashion? ‘Scarce had the rubicund Apollo spread o’er the face of the broad spacious earth the golden threads of his bright hair, scarce had the little birds of painted plumage attuned their notes to hail with dulcet and mellifluous harmony the coming of the rosy Dawn, that, deserting the soft couch of her jealous spouse, was appearing to mortals at the gates and balconies of the Manchegan horizon, when the renowned knight Don Quixote of La Mancha, quitting the lazy down, mounted his celebrated steed Rocinante and began to traverse the ancient and famous Campo de Montiel;’” which in fact he was actually traversing.',
    ],
    turns: ['8', 'to come, when the veracious'],
  },
  {
    paragraphs: [
      'Writers there are who say the first adventure he met with was that of Puerto Lápice; others say it was that of the windmills; but what I have ascertained on this point, and what I have found written in the annals of La Mancha, is that he was on the road all day, and towards nightfall his hack and he found themselves dead tired and hungry, when, looking all around to see if he could discover any castle or shepherd’s shanty where he might refresh himself and relieve his sore wants, he perceived not far out of his road an inn, which was welcome as a star guiding him to the portals, if not the palaces, of his redemption; and quickening his pace he reached it just as night was setting in. At the door were standing two young women, girls of the district as they call them, on their way to Seville with some carriers who had chanced to halt that night at the inn; and as, happen what might to our adventurer, everything he saw or imagined seemed to him to be and to happen after the fashion of what he had read of, the moment he saw the inn he pictured it to himself as a castle with its four turrets and pinnacles of shining silver, not forgetting the drawbridge and moat and all the belongings usually ascribed to castles of the sort. To this inn, which to him seemed a castle, he advanced, and at a short distance from it he checked Rocinante, hoping that some dwarf would show himself upon the battlements, and by sound of trumpet give notice that a knight was approaching the castle. But seeing that they were slow about it, and that Rocinante was in a hurry to reach the stable, he made for the inn door, and perceived the two gay damsels who were standing there, and who seemed to him to be two fair maidens or lovely ladies taking their ease at the castle gate.',
      'At this moment it so happened that a swineherd who was going through the stubbles collecting a drove of pigs (for, without any apology, that is what they are called) gave a blast of his horn to bring them together, and forthwith it seemed to Don Quixote to be what he was expecting, the signal of some dwarf announcing his arrival; and so with prodigious satisfaction he rode up to the inn and to the ladies, who, seeing a man of this sort approaching in full armor and with lance and buckler, were turning in dismay into the inn, when Don Quixote, guessing their fear by their flight, raising his pasteboard visor, disclosed his dry, dusty visage, and with courteous bearing and gentle voice addressed them, “Your ladyships need not fly or fear any rudeness, for that it belongs not to the order of knighthood which I profess to offer to any one, much less to high-born maidens as your appearance proclaims you to be.”',
    ],
    turns: ['10', 'to Don Quixote to be what'],
  },
  {
    paragraphs: [
      'The girls, who were not used to hearing rhetoric of this sort, had nothing to say in reply: they only asked him if he wanted anything to eat. “I would gladly eat a bit of something,” said Don Quixote, “for I feel it would come very seasonably.” The day happened to be a Friday, and in the whole inn there was nothing but some pieces of the fish they call in Castile “abadejo,” in Andalusia “bacallao,” and in some places “curadillo,” and in others “troutlet;” so they asked him if he thought he could eat troutlet, for there was no other fish to give him. “If there be troutlets enough,” said Don Quixote, “they will be the same thing as a trout; for it is all one to me whether I am given eight reals in small change or a piece of eight; moreover, it may be that these troutlets are like veal, which is better than beef, or kid, which is better than goat. But whatever it be let it come quickly, for the burden and pressure of arms cannot be borne without support to the inside.” They laid a table for him at the door of the inn for the sake of the air, and the host brought him a portion of ill-soaked and worse cooked stockfish, and a piece of bread as black and mouldy as his own armor; but a laughable sight it was to see him eating, for having his helmet on and the beaver up, he could not with his own hands put anything into his mouth unless some one else placed it there, and this service one of the ladies rendered him.',
    ],
    turns: ['13', 'eating, for having his helmet'],
  },
];

/** Each paragraph around a passage, cut where that stands and where a page begins. */
export const AS_TEXT = MARKED.map(({ text: marked }, i) => {
  const { paragraphs, turns } = AROUND[i]!;
  const [page, words] = turns;
  return paragraphs.map((paragraph) => {
    const [before, after] = paragraph.split(marked);
    const pieces =
      after === undefined
        ? [{ text: before! }]
        : [before!, marked, after].map((text) => ({ text, isMarked: text === marked }));
    return pieces.flatMap((piece) => {
      const at = piece.text.indexOf(words);
      if (at < 0) return [piece];
      return [{ text: piece.text.slice(0, at) }, { text: piece.text.slice(at), page }];
    });
  });
});

/** Lines of the first two chapters, as they are printed, for a wall of quotes. The first was kept last. */
export const QUOTES = [
  ['pigs', MARKED[1]!.text, 9],
  ['village', 'In a village of La Mancha, the name of which I have no desire to call to mind', 1],
  ['wits', 'with little sleep and much reading his brains got so dry that he lost his wits', 3],
  [
    'love',
    'a knight-errant without love was like a tree without leaves or fruit, or a body without a soul',
    6,
  ],
  ['arms', 'the burden and pressure of arms cannot be borne without support to the inside', 12],
  [
    'star',
    'welcome as a star guiding him to the portals, if not the palaces, of his redemption',
    9,
  ],
  ['horse', MARKED[0]!.text.replace(/\.$/, ''), 7],
] as const;
