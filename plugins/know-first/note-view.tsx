import { Button, changeItem, Markdown, useWords } from 'fairuz';
import type { NoteViewProps } from 'fairuz/next';
import { GoOver } from './go-over';
import { Line } from './line';
import { type List, listIn, withKnown } from './list';
import { remindedOf } from './margin-notes';
import * as words from './words';
import './know-first.css';

/** A note in the margin: about its passage, or on what a chapter needs. */
export function NoteView({ item, data, note }: NoteViewProps<List>) {
  const { say } = useWords();
  const list = listIn(data);
  const missing = list && remindedOf(list, note.id);
  if (!missing) return <Markdown>{note.text ?? ''}</Markdown>;
  const know = (needId: string) =>
    changeItem<List>({ kind: 'list', itemId: item.id }, (now) =>
      withKnown(listIn(now)!, needId, true),
    );
  return (
    <div className="know-first-reminder">
      <p>{say(words.chapterUses)}</p>
      {missing.map((need) => (
        <div key={need.id}>
          <h3>
            <Line>{need.name}</Line>
          </h3>
          {need.uses ? <Line>{need.uses}</Line> : null}
          <div>
            <GoOver item={item} need={need} variant="secondary" />
            <Button variant="ghost" onClick={() => void know(need.id)}>
              {say(words.know)}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
