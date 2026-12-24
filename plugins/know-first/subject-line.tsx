import { Button, Icon, type Item, openFile, useFiles, useWords } from 'fairuz';
import { AddFile } from 'fairuz/next';
import { useId } from 'react';
import { GoOver } from './go-over';
import { DownIcon } from './icons';
import { Line } from './line';
import type { Need, Reading } from './list';
import * as words from './words';

/** Something to have learned, before the chapter that uses it. */
export function SubjectLine({
  need,
  item,
  readOnly,
  isOpen,
  isNext,
  onKnow,
  onOpen,
  onAdded,
}: {
  need: Need;
  item: Item;
  readOnly: boolean;
  isOpen: boolean;
  /** The first one missing, so going over it is what to do next. */
  isNext: boolean;
  onKnow: () => void;
  onOpen: () => void;
  /** A reading is in the project now. */
  onAdded: (reading: Reading, fileId: string) => void;
}) {
  const { say } = useWords();
  const id = useId();
  const { name, uses, known, readings } = need;
  const isShown = isOpen && !known;
  return (
    <li className={known ? 'know-first-subject know-first-paper' : 'know-first-subject'}>
      <span className="know-first-check">{known ? <Icon name="check" size={14} /> : null}</span>
      <div className="know-first-name">
        <div>
          <h3>
            {known ? (
              <Line>{name}</Line>
            ) : (
              <button
                type="button"
                aria-expanded={isShown}
                aria-controls={isShown ? id : undefined}
                onClick={onOpen}
              >
                <Line>{name}</Line>
                <DownIcon size={13} />
              </button>
            )}
          </h3>
          {uses && !known ? (
            <div className="know-first-uses">
              <Line>{uses}</Line>
            </div>
          ) : null}
        </div>
        <Button
          variant="ghost"
          aria-pressed={known}
          aria-label={say(words.knowThis, { subject: name })}
          className="know-first-know"
          disabled={readOnly}
          onClick={onKnow}
        >
          {say(words.know)}
        </Button>
      </div>
      {isShown ? (
        <div id={id} className="know-first-ways">
          {readings.length > 0 ? (
            <Readings readings={readings} projectId={item.projectId} onAdded={onAdded} />
          ) : null}
          <GoOver item={item} need={need} variant={isNext ? 'primary' : 'secondary'} />
        </div>
      ) : null}
    </li>
  );
}

export function Readings({
  readings,
  projectId,
  onAdded,
}: {
  readings: readonly Reading[];
  projectId: string;
  onAdded: (reading: Reading, fileId: string) => void;
}) {
  const { say } = useWords();
  const files = useFiles(projectId);
  return (
    <ul className="know-first-readings">
      {readings.map((reading) => {
        const { title, author, part, why, suits, address, resourceId } = reading;
        return (
          <li key={JSON.stringify([title, author])}>
            {suits && readings.length > 1 ? <b>{say(words.forWhom[suits])}</b> : null}
            <cite>
              <bdi>{title}</bdi>
            </cite>
            {author || part ? (
              <span>
                {author ? <bdi>{author}</bdi> : null}
                {author && part ? ' · ' : null}
                {part ? <bdi>{part}</bdi> : null}
              </span>
            ) : null}
            {why ? (
              <div className="know-first-why">
                <Line>{why}</Line>
              </div>
            ) : null}
            {files.some(({ id }) => id === resourceId) ? (
              <button
                type="button"
                className="know-first-open"
                onClick={() => openFile(resourceId!)}
              >
                {say(words.open)}
              </button>
            ) : (
              <AddFile
                address={address}
                title={title}
                onAdded={(fileId) => onAdded(reading, fileId)}
                className="know-first-add"
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
