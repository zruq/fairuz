import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type Resource, shownWebAddress, webAddressIn } from '@fairuz/contracts';
import { type FormEvent, useId, useRef, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { ACCEPTED_FILES, type IntakeItem, needsOffice } from '../../lib/file-intake.ts';
import { filesChosen } from '../../lib/incoming-files.ts';
import type { AddFiles } from '../../state/use-add-files.ts';
import { useOfficeState } from '../../state/use-workbench-data.ts';
import { OfficeProgress } from '../office-progress.tsx';
import { ResourceIcon } from '../resource-icon.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogFooter, DialogRoot } from '../ui/dialog.tsx';
import { CloseIcon } from '../ui/icons.tsx';
import { ProgressBar } from '../ui/progress-bar.tsx';
import { LinkField } from './link-field.tsx';
import { PictureStrip } from './picture-strip.tsx';
import { useFileDrop } from './use-file-drop.ts';

interface AddFilesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: AddFiles;
  onAdded: (first: Resource) => void;
}

/** What is about to join the project, as it will be listed there. */
export function AddFilesDialog({ open, onOpenChange, files, onAdded }: AddFilesDialogProps) {
  const { t } = useLingui();
  const format = useFormatters();
  const [typed, setTyped] = useState('');
  const { items, progress, settingUp } = files;
  const adding = progress !== null || settingUp;
  const dropping = useFileDrop('window', (incoming) => void files.take(incoming), open && !adding);
  const officeFiles = open && items.some(needsOffice);
  const { data: office, isPending: findingOffice } = useOfficeState(officeFiles);
  const officeMissing = officeFiles && office !== undefined && office.phase !== 'ready';
  const downloadMb = office?.downloadMb ?? null;

  function close() {
    onOpenChange(false);
    files.clear();
    setTyped('');
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const typedLink = webAddressIn(typed);
    if ((items.length === 0 && !typedLink) || adding) return;
    if (typedLink) setTyped('');
    const added = await files.add({
      setUpOffice: officeMissing && downloadMb !== null,
      typedLink,
    });
    if (added?.top) onAdded(added.top);
    if (added?.complete) close();
  }

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      // A click beside the window would lose the order the photos were put in.
      disablePointerDismissal={items.length > 0}
    >
      <DialogContent title={t`Add files`} wide={items.length > 0}>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-sm">
          {items.length > 0 ? (
            <ul className="-mx-2 max-h-[55vh] space-y-1 overflow-y-auto px-2">
              {items.map((item) => (
                <ItemRow key={item.id} item={item} files={files} disabled={adding} />
              ))}
            </ul>
          ) : null}

          <FilePicker
            large={items.length === 0}
            dropping={dropping}
            reading={files.reading}
            disabled={adding}
            onChosen={(list) => void files.take(filesChosen(list))}
          />

          <LinkField
            typed={typed}
            disabled={adding}
            onType={setTyped}
            onLinks={(addresses) => {
              files.takeLinks(addresses);
              setTyped('');
            }}
          />

          {files.skipped.length > 0 ? (
            <p className="text-amber-800">
              {t({
                message: `These can’t be opened yet: ${ph({ names: format.list(files.skipped) })}. If you can save them as PDF, add that instead.`,
                comment: 'names is a list of file names',
              })}
            </p>
          ) : null}
          {files.unopened.length > 0 ? (
            <p className="text-amber-800">
              {t({
                message: `Couldn’t open ${ph({ names: format.list(files.unopened) })}. It may be damaged, locked with a password, or no longer there.`,
                comment: 'names is one or more names of zips, folders or files',
              })}
            </p>
          ) : null}

          {officeMissing && !settingUp ? (
            <p className="text-stone-700">
              {downloadMb === null ? (
                <Trans>
                  Slides, Word files, and XLS or ODS tables need LibreOffice, a free app. Install
                  the latest version from libreoffice.org, then add them.
                </Trans>
              ) : (
                <Trans comment="downloadMb is a number of megabytes">
                  Slides, Word files, and XLS or ODS tables need LibreOffice, a free app. Fairuz
                  sets it up for you: a one-time download of{' '}
                  {ph({ downloadMb: format.number(downloadMb) })} MB.
                </Trans>
              )}
            </p>
          ) : null}
          {files.setupError ? (
            <p role="alert" className="text-red-700">
              {files.setupError}
            </p>
          ) : null}

          <DialogFooter className="items-center">
            {settingUp ? (
              <OfficeProgress state={office} />
            ) : progress ? (
              <div role="status" className="me-auto flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 text-stone-600">
                  {progress.total > 1 ? (
                    <Trans>
                      Adding {ph({ current: progress.current })} of {ph({ total: progress.total })}…
                    </Trans>
                  ) : (
                    <Trans>Adding…</Trans>
                  )}
                </span>
                <ProgressBar fraction={progress.fraction} />
              </div>
            ) : null}
            {adding ? (
              <Button variant="ghost" onClick={files.stop}>
                <Trans>Stop</Trans>
              </Button>
            ) : (
              <DialogClose
                render={
                  <Button variant="ghost">
                    <Trans>Cancel</Trans>
                  </Button>
                }
              />
            )}
            <Button
              type="submit"
              variant="primary"
              disabled={
                (items.length === 0 && !webAddressIn(typed)) ||
                adding ||
                files.reading ||
                (officeFiles && findingOffice)
              }
            >
              {officeMissing && downloadMb !== null ? (
                <Trans>Download and add</Trans>
              ) : (
                <Trans>Add to project</Trans>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>
  );
}

function FilePicker({
  large,
  dropping,
  reading,
  disabled,
  onChosen,
}: {
  large: boolean;
  dropping: boolean;
  reading: boolean;
  disabled: boolean;
  onChosen: (list: FileList) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <div
      data-over={dropping ? '' : undefined}
      className={`fairuz-drop flex items-center justify-center gap-3 ${
        large ? 'min-h-52 flex-col px-6 py-10' : 'min-h-12 px-3'
      }`}
    >
      {large ? (
        <p className="text-center text-sm font-medium">
          <Trans>Drop files here</Trans>
        </p>
      ) : null}
      <Button variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
        {large ? <Trans>Choose files…</Trans> : <Trans>Add more…</Trans>}
      </Button>
      {reading ? (
        <p role="status">
          <Trans>Reading files…</Trans>
        </p>
      ) : large ? (
        <p className="text-center text-xs text-stone-600">
          <Trans>
            PDFs, slides, Word and Excel files, CSV, e-books, photos and text files, also in a
            folder or a zip
          </Trans>
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPTED_FILES}
        onChange={(e) => {
          if (e.target.files?.length) onChosen(e.target.files);
          // Choosing the same file again counts as a change.
          e.target.value = '';
        }}
      />
    </div>
  );
}

function ItemRow({
  item,
  files,
  disabled,
}: {
  item: IntakeItem;
  files: AddFiles;
  disabled: boolean;
}) {
  const { t } = useLingui();
  const separateId = useId();
  const pictures = item.kind === 'images' ? item.pictures : [];
  const separate = item.kind === 'images' && item.separate && pictures.length > 1;
  const address = item.kind === 'web' ? shownWebAddress(item.address) : undefined;

  return (
    <li className="space-y-2 rounded-lg bg-stone-50 p-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-tool">
          <ResourceIcon kind={item.kind} size={14} />
        </span>
        <input
          type="text"
          dir="auto"
          aria-label={t`Title`}
          value={item.title}
          placeholder={address}
          title={address}
          maxLength={240}
          disabled={disabled || separate}
          onChange={(e) => files.change(item, { title: e.target.value, titleIsOwn: true })}
          // Beside its icon whatever its language, as in the sidebar.
          className="fairuz-field min-w-0 flex-1 truncate border-transparent bg-transparent px-1.5 [text-align:-webkit-match-parent] not-disabled:hover:border-edge focus:border-nuqta"
        />
        <Button
          variant="ghost"
          icon={<CloseIcon size={13} />}
          disabled={disabled}
          aria-label={t`Remove ${ph({ title: item.title || (address ?? '') })}`}
          onClick={() => files.remove(item)}
        />
      </div>
      {item.error ? (
        <p role="alert" className="whitespace-pre-line ps-7 text-red-700">
          {item.error}
        </p>
      ) : null}
      {item.kind === 'images' ? (
        <>
          <PictureStrip
            pictures={pictures}
            disabled={disabled}
            onChange={(change) => {
              const left = change(pictures);
              if (left.length === 0) files.remove(item);
              else files.change(item, (now) => ({ pictures: change(now.pictures), error: null }));
            }}
          />
          {pictures.length > 1 ? (
            <label
              htmlFor={separateId}
              className="flex w-fit cursor-pointer items-center gap-2 text-stone-700"
            >
              <input
                id={separateId}
                type="checkbox"
                checked={item.separate}
                disabled={disabled}
                onChange={(e) => files.change(item, { separate: e.target.checked })}
                className="fairuz-checkbox"
              />
              <Trans>Keep each photo as its own file</Trans>
            </label>
          ) : null}
        </>
      ) : null}
    </li>
  );
}
