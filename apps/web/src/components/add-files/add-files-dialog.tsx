import { ph } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type Resource, webAddressIn } from '@fairuz/contracts';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useFormatters } from '../../i18n/format.ts';
import { ACCEPTED_FILES, type IntakeItem, needsOffice } from '../../lib/file-intake.ts';
import { filesChosen, type Incoming } from '../../lib/incoming-files.ts';
import { FILE_KIND_LABELS } from '../../lib/labels.ts';
import type { AddFiles } from '../../state/use-add-files.ts';
import { useOfficeState } from '../../state/use-workbench-data.ts';
import { OfficeProgress } from '../office-progress.tsx';
import { Button } from '../ui/button.tsx';
import { DialogClose, DialogContent, DialogRoot } from '../ui/dialog.tsx';
import { CloseIcon, GlobeIcon, PlusIcon } from '../ui/icons.tsx';
import { ProgressBar } from '../ui/progress-bar.tsx';
import './add-files.css';
import { Sheet } from './file-look.tsx';
import { ItemRow, OnlyItem } from './item-parts.tsx';
import { type LinkDraft, LinkField, WrongLink } from './link-field.tsx';
import { Specimens } from './specimens.tsx';
import { useFileDrop } from './use-file-drop.ts';
import { usePasted } from './use-pasted.ts';

interface AddFilesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: AddFiles;
  onAdded: (first: Resource) => void;
}

/** What is in the window: nothing yet, a link to write, the only file, or a list. */
type Layout = 'empty' | 'link' | 'one' | 'list';

function layoutOf(items: readonly IntakeItem[], hasDraft: boolean): Layout {
  const [only, ...others] = items;
  if (!only) return hasDraft ? 'link' : 'empty';
  const isAlone = others.length === 0 && !hasDraft;
  // Several photos have an order, which takes room.
  return isAlone && !(only.kind === 'images' && only.pictures.length > 1) ? 'one' : 'list';
}

/** What is about to join the project, as it will be listed there. */
export function AddFilesDialog({ open, onOpenChange, files, onAdded }: AddFilesDialogProps) {
  const { t } = useLingui();
  const format = useFormatters();
  const [link, setLink] = useState<LinkDraft | null>(null);
  const { items, progress, settingUp } = files;
  const adding = progress !== null || settingUp;
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const take = (incoming: Promise<Incoming>) => void files.take(incoming);
  const dropping = useFileDrop('window', take, open && !adding);
  usePasted(take, open && !adding);
  const officeFiles = open && items.some(needsOffice);
  const { data: office, isPending: findingOffice } = useOfficeState(officeFiles);
  const officeMissing = officeFiles && office !== undefined && office.phase !== 'ready';
  const downloadMb = office?.downloadMb ?? null;

  const [only] = items;
  const wanted = layoutOf(items, link !== null);
  const [layout, setLayout] = useState(wanted);
  // Files leave as they are added, and what is left of them stays where it is.
  if (layout !== wanted && !adding) setLayout(wanted);

  // What had the keyboard can be gone, such as a row that was removed.
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open && document.activeElement === document.body) main.current?.focus();
  }, [open, layout, items.length]);

  const choose = () => input.current?.click();

  function close() {
    onOpenChange(false);
    files.clear();
    setLink(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (adding) return;
    const typedLink = link && webAddressIn(link.text);
    if (link?.text.trim() && !typedLink) {
      setLink({ ...link, isWrong: true });
      return;
    }
    if (items.length === 0 && !typedLink) return;
    // It has a row of its own from now on. By itself it stays where it was written.
    if (layout === 'list') setLink(null);
    const added = await files.add({
      setUpOffice: officeMissing && downloadMb !== null,
      typedLink,
    });
    setLink(null);
    if (added?.top) onAdded(added.top);
    if (added?.complete) close();
  }

  const linkField = link ? (
    <LinkField
      draft={link}
      disabled={adding}
      onChange={setLink}
      onLinks={(addresses) => {
        files.takeLinks(addresses);
        setLink(null);
      }}
      onGiveUp={() => setLink(null)}
    />
  ) : null;

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      // A click beside the window would lose the order the photos were put in.
      disablePointerDismissal={items.length > 0}
    >
      <DialogContent title={t`Add files`} flush>
        <form onSubmit={(e) => void handleSubmit(e)} className="relative text-sm">
          <input
            ref={input}
            id={inputId}
            type="file"
            multiple
            hidden
            disabled={adding}
            accept={ACCEPTED_FILES}
            onChange={(e) => {
              if (e.target.files?.length) take(filesChosen(e.target.files));
              // Choosing the same file again counts as a change.
              e.target.value = '';
            }}
          />
          {layout === 'list' ? (
            <>
              <p aria-hidden className="add-list-name fairuz-on-ink">
                <Trans>Add files</Trans>
              </p>
              <ul className="add-rows">
                {items.map((item) => (
                  <ItemRow key={item.id} item={item} files={files} disabled={adding} />
                ))}
                {link ? (
                  <li className="add-row">
                    <span className="add-row-look">
                      <Sheet kind="web" look={null} />
                    </span>
                    <div className="add-row-words">
                      {linkField}
                      {link.isWrong ? (
                        <WrongLink />
                      ) : (
                        <p className="add-about">{t(FILE_KIND_LABELS.web)}</p>
                      )}
                    </div>
                    <div className="add-row-actions">
                      <Button
                        variant="ghost"
                        icon={<CloseIcon size={16} />}
                        disabled={adding}
                        aria-label={t`Cancel`}
                        onClick={() => setLink(null)}
                      />
                    </div>
                  </li>
                ) : null}
              </ul>
            </>
          ) : layout === 'one' ? (
            <div className="add-stage fairuz-on-ink">
              {only ? <OnlyItem key={only.id} item={only} files={files} disabled={adding} /> : null}
            </div>
          ) : layout === 'link' ? (
            <div className="add-stage fairuz-on-ink">
              <div className="add-name">{linkField}</div>
              <div className="add-line">{link?.isWrong ? <WrongLink /> : null}</div>
              <div className="add-held">
                <Sheet kind="web" look={null} />
              </div>
            </div>
          ) : (
            <label
              htmlFor={inputId}
              className="add-stage fairuz-on-ink is-empty"
              data-over={dropping || undefined}
            >
              <span role="status" className="add-name">
                {dropping ? (
                  <Trans>Drop to add to this project</Trans>
                ) : files.reading ? (
                  <Trans>Reading files…</Trans>
                ) : (
                  <Trans>Drop files or paste a link</Trans>
                )}
              </span>
              <span className="add-line">
                <Trans>
                  PDFs, slides, Word and Excel files, CSV, e-books, photos and text files, also in a
                  folder or a zip
                </Trans>
              </span>
              <Specimens />
            </label>
          )}

          <div className="add-notes empty:hidden">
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
          </div>

          <div className="add-bar fairuz-end">
            {settingUp ? (
              <OfficeProgress state={office} />
            ) : progress ? (
              <div role="status" className="flex min-w-0 flex-1 items-center gap-2">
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
            ) : (
              <div className="add-ways">
                {layout === 'one' || layout === 'list' ? (
                  <Button
                    variant="secondary"
                    icon={<PlusIcon size={16} />}
                    busy={files.reading}
                    onClick={choose}
                  >
                    {files.reading ? <Trans>Reading files…</Trans> : <Trans>Add more…</Trans>}
                  </Button>
                ) : null}
                {link ? null : (
                  <Button
                    variant="secondary"
                    icon={<GlobeIcon size={16} />}
                    onClick={() => setLink({ text: '', isWrong: false })}
                  >
                    <Trans>Add a web page…</Trans>
                  </Button>
                )}
              </div>
            )}
            {adding ? (
              <Button variant="ghost" onClick={files.stop}>
                <Trans>Stop</Trans>
              </Button>
            ) : layout === 'link' ? (
              <Button variant="ghost" onClick={() => setLink(null)}>
                <Trans>Back</Trans>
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
            {/* One button, whatever comes next, so that it keeps the keyboard. */}
            <Button
              ref={main}
              type={layout === 'empty' ? 'button' : 'submit'}
              variant="primary"
              focusableWhenDisabled
              disabled={
                adding ||
                (layout !== 'empty' && files.reading) ||
                (layout === 'link' && !link?.text.trim()) ||
                (officeFiles && findingOffice)
              }
              onClick={layout === 'empty' ? choose : undefined}
            >
              {layout === 'empty' ? (
                <Trans>Choose files…</Trans>
              ) : officeMissing && downloadMb !== null ? (
                <Trans>Download and add</Trans>
              ) : (
                <Trans>Add to project</Trans>
              )}
            </Button>
          </div>

          {/* It takes the drop itself: photos under it would refuse what is not one of them. */}
          {dropping && layout !== 'empty' ? (
            <div className="fairuz-drop absolute inset-2 z-10 grid place-items-center bg-chosen-place/90 p-2 text-center font-medium">
              <Trans>Drop to add to this project</Trans>
            </div>
          ) : null}
        </form>
      </DialogContent>
    </DialogRoot>
  );
}
