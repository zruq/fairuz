import { ph, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { shownWebAddress } from '@fairuz/contracts';
import { useId, useRef } from 'react';
import type { IntakeItem, PicturesItem } from '../../lib/file-intake.ts';
import { FILE_KIND_LABELS } from '../../lib/labels.ts';
import type { AddFiles } from '../../state/use-add-files.ts';
import { Button } from '../ui/button.tsx';
import { CloseIcon, FolderIcon, TurnIcon } from '../ui/icons.tsx';
import { FileLook, useLook } from './file-look.tsx';
import { PictureStrip } from './picture-strip.tsx';

interface ItemProps {
  item: IntakeItem;
  files: AddFiles;
  disabled: boolean;
}

/** One in a list of several, or photos that make one document. */
export function ItemRow({ item, files, disabled }: ItemProps) {
  const place = useRef<HTMLSpanElement>(null);
  const look = useLook('file' in item ? item.file : null, item.kind, place);
  return (
    <li className="add-row">
      <span ref={place} className="add-row-look">
        <FileLook item={item} look={look} />
      </span>
      <div className="add-row-words">
        <TitleField item={item} files={files} disabled={disabled} />
        <About item={item} pageCount={look?.pageCount ?? null} />
        <Problem item={item} />
        {item.kind === 'images' && item.pictures.length > 1 ? (
          <Photos item={item} files={files} disabled={disabled} />
        ) : null}
      </div>
      <div className="add-row-actions">
        <ItemActions item={item} files={files} disabled={disabled} />
      </div>
    </li>
  );
}

/** The only one: its first page stands where the specimens were. */
export function OnlyItem({ item, files, disabled }: ItemProps) {
  const place = useRef<HTMLDivElement>(null);
  const look = useLook('file' in item ? item.file : null, item.kind, place);
  return (
    <>
      <div className="add-name">
        <TitleField item={item} files={files} disabled={disabled} />
      </div>
      <div className="add-line">
        <About item={item} pageCount={look?.pageCount ?? null} />
        <Problem item={item} />
      </div>
      <div ref={place} className={`add-held ${item.kind === 'images' ? 'is-photo' : ''}`}>
        <FileLook item={item} look={look} />
        <div className="add-held-actions">
          <ItemActions item={item} files={files} disabled={disabled} />
        </div>
      </div>
    </>
  );
}

function TitleField({ item, files, disabled }: ItemProps) {
  const { t } = useLingui();
  const address = item.kind === 'web' ? shownWebAddress(item.address) : undefined;
  return (
    <input
      type="text"
      dir="auto"
      aria-label={t`Title`}
      value={item.title}
      placeholder={address}
      title={address}
      maxLength={240}
      disabled={disabled || (item.kind === 'images' && isApart(item))}
      onChange={(e) => files.change(item, { title: e.target.value, titleIsOwn: true })}
      className="add-field"
    />
  );
}

/** What it is, how long, and the folder it lay in, which tells two of one name apart. */
function About({ item, pageCount }: { item: IntakeItem; pageCount: number | null }) {
  const { t } = useLingui();
  const folder = 'file' in item ? item.folders.at(-1) : undefined;
  const photoCount = item.kind === 'images' ? item.pictures.length : 0;
  return (
    <p className="add-about">
      <span>
        {item.kind === 'images'
          ? t({ message: plural(photoCount, { one: '# photo', other: '# photos' }) })
          : t(FILE_KIND_LABELS[item.kind])}
      </span>
      {pageCount ? (
        <span>{t({ message: plural(pageCount, { one: '# page', other: '# pages' }) })}</span>
      ) : null}
      {folder ? (
        <span className="flex min-w-0 items-center gap-1">
          <FolderIcon size={13} />
          <bdi className="truncate">{folder}</bdi>
        </span>
      ) : null}
    </p>
  );
}

function Problem({ item }: { item: IntakeItem }) {
  return item.error ? (
    <p role="alert" className="add-problem">
      {item.error}
    </p>
  ) : null;
}

function ItemActions({ item, files, disabled }: ItemProps) {
  const { t } = useLingui();
  const [photo, ...others] = item.kind === 'images' ? item.pictures : [];
  const name = item.title || (item.kind === 'web' ? shownWebAddress(item.address) : '');
  return (
    <div className="flex">
      {item.kind === 'images' && photo && others.length === 0 ? (
        <Button
          variant="ghost"
          icon={<TurnIcon size={16} />}
          disabled={disabled}
          aria-label={t`Turn the photo`}
          title={t`Turn the photo`}
          onClick={() =>
            files.change(item, (now) => ({
              pictures: now.pictures.map((one) => ({ ...one, turns: (one.turns + 1) % 4 })),
            }))
          }
        />
      ) : null}
      <Button
        variant="ghost"
        icon={<CloseIcon size={16} />}
        disabled={disabled}
        aria-label={t`Remove ${ph({ title: name })}`}
        onClick={() => files.remove(item)}
      />
    </div>
  );
}

/** Each photo becomes a file under its own name. */
const isApart = ({ separate, pictures }: PicturesItem) => separate && pictures.length > 1;

/** Several photos: their order, and whether they are one document. */
function Photos({ item, files, disabled }: ItemProps & { item: PicturesItem }) {
  const apartId = useId();
  return (
    <div className="mt-2.5 space-y-2.5">
      <PictureStrip
        pictures={item.pictures}
        disabled={disabled}
        onChange={(change) => {
          if (change(item.pictures).length === 0) files.remove(item);
          else files.change(item, (now) => ({ pictures: change(now.pictures), error: null }));
        }}
      />
      <label
        htmlFor={apartId}
        className="flex w-fit cursor-pointer items-center gap-2 text-stone-700"
      >
        <input
          id={apartId}
          type="checkbox"
          checked={item.separate}
          disabled={disabled}
          onChange={(e) => files.change(item, { separate: e.target.checked })}
          className="fairuz-checkbox"
        />
        <Trans>Keep each photo as its own file</Trans>
      </label>
    </div>
  );
}
