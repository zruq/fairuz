import { Button, Dialog, TextField, useWords } from 'fairuz';
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';
import { splitNames } from './finding';
import type { Term } from './term';
import { TermText } from './term-text';
import * as words from './words';

type Said = Partial<Pick<Term, 'term' | 'also' | 'meaning' | 'example' | 'notThis'>>;

/** A term with what was written in the dialog. How a formula is typed goes with that formula. */
export const withSaid = ({ plain, ...term }: Term, said: Said): Term => ({
  ...term,
  ...(plain && !said.term ? { plain } : {}),
  ...said,
});

/** With its row on the page: an entry begins on the side where its term does. */
const FROM_THE_RIGHT = /^\P{L}*[\p{scx=Arabic}\p{scx=Hebrew}]/u;
const directionOf = (term: string) => {
  const inWords = term.replace(/\$[^$]*\$/g, '');
  if (!/\p{L}/u.test(inWords)) return undefined;
  return FROM_THE_RIGHT.test(inWords) ? 'rtl' : 'ltr';
};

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

  const dir = directionOf(term.term);
  return (
    <Dialog
      title={say(words.editTerm)}
      onClose={onClose}
      next={{
        cover: (
          <div dir={dir} className="glossary-form-head">
            <AsRead text={name} className="glossary-term">
              <TextField
                form={formId}
                label={say(words.term)}
                placeholder={say(words.term)}
                value={name}
                onChange={setName}
                className="is-line glossary-line"
              />
            </AsRead>
            <AsRead text={also}>
              <TextField
                form={formId}
                label={say(words.otherNames)}
                placeholder={say(words.otherNamesHint)}
                value={also}
                onChange={setAlso}
                className="is-line glossary-line"
              />
            </AsRead>
          </div>
        ),
      }}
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
        dir={dir}
        className="glossary-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="glossary-field">
          <span aria-hidden>{say(words.meaning)}</span>
          <div>
            <OneText
              label={say(words.meaning)}
              hint={say(words.meaningHint)}
              value={meaning}
              onChange={setMeaning}
            />
          </div>
        </div>
        <Texts
          label={say(words.examples)}
          hint={say(words.exampleHint)}
          more={say(words.addExample)}
          texts={example}
          onChange={setExample}
        />
        <Texts
          label={say(words.watchOut)}
          hint={say(words.warningHint)}
          more={say(words.addWarning)}
          texts={notThis}
          onChange={setNotThis}
          isWarning
        />
      </form>
    </Dialog>
  );
}

/** An empty one goes when it is saved. */
const written = (texts: readonly string[]) => texts.map((text) => text.trim()).filter(Boolean);

/** Any number of texts, each on a line. There is always one to write on. */
function Texts({
  label,
  hint,
  more,
  texts,
  isWarning,
  onChange,
}: {
  label: string;
  hint: string;
  /** The button for one more. */
  more: string;
  texts: readonly string[];
  isWarning?: boolean;
  onChange: (texts: string[]) => void;
}) {
  const fields = texts.length > 0 ? texts : [''];
  const [added, setAdded] = useState<number | null>(null);
  return (
    <div role="group" aria-label={label} data-warning={isWarning} className="glossary-field">
      <span aria-hidden>{label}</span>
      <div>
        {fields.map((text, i) => (
          <OneText
            // They have nothing but their place to tell them apart.
            // oxlint-disable-next-line react/no-array-index-key
            key={i}
            label={fields.length > 1 ? `${label} ${i + 1}` : label}
            hint={hint}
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
    </div>
  );
}

/** A sentence or two: Enter saves, as in a field of one line. */
function OneText({
  label,
  hint,
  value,
  autoFocus,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <AsRead text={value}>
      <TextField
        lines={2}
        // As high as what is in it.
        style={{ minHeight: 0 }}
        className="is-line glossary-line"
        label={label}
        placeholder={hint}
        value={value}
        autoFocus={autoFocus}
        onChange={(next) => onChange(next.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
    </AsRead>
  );
}

/** What has a formula or another term in it reads as on the page, until it is written in. */
function AsRead({
  text,
  className = '',
  children,
}: {
  text: string;
  className?: string;
  /** The field that has the text. */
  children: ReactNode;
}) {
  const isWrittenOtherwise = /\$[^$]+\$|\[\[|[*_`]/.test(text);
  return (
    <div className={`glossary-as-read ${className}`}>
      {children}
      {isWrittenOtherwise ? (
        <div aria-hidden dir="auto">
          <TermText text={text} />
        </div>
      ) : null}
    </div>
  );
}
