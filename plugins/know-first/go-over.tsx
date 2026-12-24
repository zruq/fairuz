import { type Item, useWords } from 'fairuz';
import { mentionOf, StartChat } from 'fairuz/next';
import type { Need } from './list';
import * as words from './words';

/** Keeps a name in one piece inside a sentence that is written the other way. */
const isolate = (name: string) => `\u2068${name}\u2069`;

/** The tutor teaches it in a chat of its own, as far as this book needs it. */
export function GoOver({
  item,
  need: { name },
  variant,
}: {
  item: Item;
  need: Need;
  variant: 'primary' | 'secondary';
}) {
  const { say } = useWords();
  const message = say(words.pleaseGoOver, { subject: isolate(name), item: mentionOf(item) });
  return (
    <StartChat
      projectId={item.projectId}
      message={message}
      variant={variant}
      className="know-first-go-over"
    >
      {say(words.goOver)}
    </StartChat>
  );
}
