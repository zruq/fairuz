import { Button, Dialog, TextField, useWords } from 'fairuz';
import { type KeyboardEvent, useId, useState } from 'react';
import { splitNames } from './finding';
import type { Term } from './term';
import * as words from './words';

type Said = Partial<Pick<Term, 'term' | 'also' | 'meaning' | 'example' | 'notThis'>>;

/** A term with what was written in the dialog. How a formula is typed goes with that formula. */
export const withSaid = ({ plain, ...term }: Term, said: Said): Term => ({
  ...term,
  ...(plain && !said.term ? { plain } : {}),
  ...said,
});

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Changes one term, or takes it out. */
export function TermDialog({
  term: termNow,
  onSave,
  onDelete,
  onClose,
}: {
  term: Term;
  /** Only what they changed: the tutor can have changed the rest meanwhile. */
  onSave: (said: Said) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { say } = useWords();
  const formId = useId();
  const [term] = useState(termNow);
  const [name, setName] = useState(term.term);
  const alsoThen = term.also.join(', ');
  const [also, setAlso] = useState(alsoThen);
  const [meaning, setMeaning] = useState(term.meaning);
  const [example, setExample] = useState(term.example);
  const [notThis, setNotThis] = useState(term.notThis);
  /** Pressed once: the next press deletes it. */
  const [asksToDelete, setAsksToDelete] = useState(false);
  const isReady = Boolean(name.trim() && meaning.trim());

  const save = () => {
    if (!isReady) return;
    const said: Required<Said> = {
      term: name.trim(),
      // A name can have a comma in it, which is none between two.
      also: also === alsoThen ? term.also : splitNames(also),
      meaning: meaning.trim(),
      example: written(example),
      notThis: written(notThis),
    };
    onSave(
      Object.fromEntries(
        Object.entries(said).filter(([field, value]) => !isSame(value, term[field as keyof Term])),
      ),
    );
  };

  return (
    <Dialog
      title={say(words.editTerm)}
      wide
      onClose={onClose}
      buttons={
        <>
          <Button
            variant={asksToDelete ? 'danger' : 'ghost'}
            onClick={() => (asksToDelete ? onDelete() : setAsksToDelete(true))}
            className="me-auto"
          >
            {say(asksToDelete ? words.deleteTerm : words.deleteTermFirst)}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {say(words.cancel)}
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!isReady}>
            {say(words.save)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="glossary-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="glossary-form-names">
          <Field label={say(words.term)} value={name} onChange={setName} />
          <Field label={say(words.otherNames)} value={also} onChange={setAlso} />
        </div>
        <Field label={say(words.meaning)} value={meaning} onChange={setMeaning} isLong />
        <Texts
          label={say(words.examples)}
          more={say(words.addExample)}
          texts={example}
          onChange={setExample}
        />
        <Texts
          label={say(words.watchOut)}
          more={say(words.addWarning)}
          texts={notThis}
          onChange={setNotThis}
        />
      </form>
    </Dialog>
  );
}

/** An empty one goes when it is saved. */
const written = (texts: readonly string[]) => texts.map((text) => text.trim()).filter(Boolean);

/** Any number of texts, each in a field. There is always one to write in. */
function Texts({
  label,
  more,
  texts,
  onChange,
}: {
  label: string;
  /** The button for one more. */
  more: string;
  texts: readonly string[];
  onChange: (texts: string[]) => void;
}) {
  const fields = texts.length > 0 ? texts : [''];
  const [added, setAdded] = useState<number | null>(null);
  return (
    <div role="group" aria-label={label} className="glossary-field">
      <span>{label}</span>
      {fields.map((text, i) => (
        <OneText
          // They have nothing but their place to tell them apart.
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          label={fields.length > 1 ? `${label} ${i + 1}` : label}
          value={text}
          autoFocus={i === added}
          onChange={(next) => onChange(fields.with(i, next))}
        />
      ))}
      {fields.at(-1)?.trim() ? (
        <Button
          variant="ghost"
          icon="add"
          onClick={() => {
            onChange([...fields, '']);
            setAdded(fields.length);
          }}
        >
          {more}
        </Button>
      ) : null}
    </div>
  );
}

function Field({
  label,
  value,
  isLong = false,
  onChange,
}: {
  label: string;
  value: string;
  isLong?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="glossary-field">
      <span aria-hidden>{label}</span>
      {isLong ? (
        <OneText label={label} value={value} onChange={onChange} />
      ) : (
        <TextField label={label} value={value} onChange={onChange} />
      )}
    </div>
  );
}

/** A sentence or two: Enter saves, as in a field of one line. */
function OneText({
  label,
  value,
  autoFocus,
  onChange,
}: {
  label: string;
  value: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      lines={2}
      label={label}
      value={value}
      autoFocus={autoFocus}
      onChange={(next) => onChange(next.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
