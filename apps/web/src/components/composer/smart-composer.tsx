import { ph } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { RichField, type RichFieldProps } from '../rich-field/rich-field.tsx';
import { Button } from '../ui/button.tsx';
import { ArrowUpIcon, CloseIcon, PaperclipIcon, PenIcon, StopIcon } from '../ui/icons.tsx';
import {
  isRichFieldEditorTarget,
  shouldComposerHandleTransfer,
  shouldSubmitOnKeyDown,
} from './composer-keys.ts';
import {
  extractImageFileFromDataTransfer,
  type ImageAttachResult,
  readImageFile,
} from './image-utils.ts';

export interface ComposerAttachment {
  id: string;
  kind: 'ink' | 'attachment';
  previewUrl?: string | null;
  label?: string;
}

export interface SmartComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit?: () => void | Promise<void>;
  submitOnEnter?: boolean;
  disabled?: boolean;
  canSubmit?: boolean;
  submitLabel?: string;
  /** Round arrow button (chat) instead of a labelled one; `submitLabel` becomes its name. */
  iconSubmit?: boolean;
  hideSubmitButton?: boolean;
  isStreaming?: boolean;
  onCancelStreaming?: () => void;
  placeholder?: string;
  minRows?: number;
  /** Tailwind max-height for the text box; it grows with its text up to this. */
  maxHeightClass?: string;
  attachments?: ComposerAttachment[];
  onRemoveAttachment?: (id: string) => void;
  savingAttachment?: boolean;
  onAttachImage?: (result: ImageAttachResult) => void | Promise<void>;
  /** Shows a Draw button; the caller opens what is there to draw with, which a plugin brings. */
  onSketch?: () => void;
  /**
   * Renders the compact Tiptap `RichField` (Markdown-controlled) instead of a `<textarea>`.
   * In rich mode, Enter always inserts a newline/paragraph and Ctrl/Cmd+Enter submits when
   * allowed. Defaults to `false` (tutor chat stays a plain textarea).
   */
  richText?: boolean;
  /**
   * `composer` (default): the chat box, a bordered card with its actions inside.
   * `answer`: the learner's answer on the card of a question, a field written in the reading
   * serif that grows with the text. Selecting text formats it, `menuButton` and `/` add lists,
   * equations, a sketch (`onSketch`) or an image (`onAttachImage`), and images can be pasted or
   * dropped. Rich text only.
   */
  frame?: 'composer' | 'answer';
  /** The chat box over the text of a chat: a sheet instead of a card. */
  isFloating?: boolean;
  /** Accessible label for the text input (textarea or rich field). */
  ariaLabel?: string;
  /**
   * Optional keydown intercept for the `<textarea>`. Not supported when `richText` is `true`
   * (ProseMirror owns key handling in rich mode).
   */
  onKeyDownIntercept?: (e: ReactKeyboardEvent<HTMLTextAreaElement>) => boolean;
  topSlot?: ReactNode;
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  /** Changing this number moves keyboard focus into the text box (e.g. after a suggestion fills it). */
  focusToken?: number;
  /**
   * Rich text only: bold/italic/equation/list buttons under the text (default true). Off, the
   * footer keeps `footerLeft` beside the attach button, and formatting happens through Markdown
   * shortcuts, the selection bubble and `/`.
   */
  formatting?: boolean;
  /** Rich text only: a message box, whose attachments stand in the text. */
  attachmentsRef?: RichFieldProps['attachmentsRef'];
  /** Rich text only: enables the `@` menu (see `RichField`). */
  mentions?: RichFieldProps['mentions'];
  /** Rich text only: everything the `/` menu offers. */
  slashCommands?: RichFieldProps['slashCommands'];
  slashGroups?: RichFieldProps['slashGroups'];
  /** Rich text only: names a `+` that opens the `/` menu, which then has to offer images itself. */
  menuButton?: string;
  /** Rich text only: Escape while typing. */
  onCancel?: () => void;
}

/**
 * Unified multimodal composer shared by Tutor Chat and Assessments:
 * - Auto-growing `dir="auto"` textarea with IME-safe submit handling (`submitOnEnter` configurable)
 * - Direct clipboard image paste (`Ctrl/Cmd+V`) and drag-and-drop anywhere on the card
 * - Compact `Attach` file picker, and a `Draw` button when the caller offers a sketch canvas
 */
export function SmartComposer({
  value,
  onChange,
  onSubmit,
  submitOnEnter = true,
  disabled = false,
  canSubmit,
  submitLabel,
  iconSubmit = false,
  hideSubmitButton = false,
  isStreaming = false,
  onCancelStreaming,
  placeholder,
  minRows = 1,
  maxHeightClass = 'max-h-44',
  attachments = [],
  onRemoveAttachment,
  savingAttachment = false,
  onAttachImage,
  onSketch,
  richText = false,
  frame = 'composer',
  isFloating = false,
  ariaLabel,
  onKeyDownIntercept,
  topSlot,
  footerLeft,
  footerRight,
  focusToken,
  formatting = true,
  mentions,
  attachmentsRef,
  slashCommands,
  slashGroups,
  menuButton,
  onCancel,
}: SmartComposerProps) {
  const { t } = useLingui();
  const sendLabel = submitLabel ?? t`Send`;
  const fieldPlaceholder = placeholder ?? t`Write a message…`;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  // Grow the text box with its text, up to its CSS max-height (textarea mode only)
  useEffect(() => {
    if (richText) return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = Number.parseFloat(getComputedStyle(el).maxHeight);
    const nextHeight = Number.isFinite(max) ? Math.min(max, el.scrollHeight) : el.scrollHeight;
    el.style.height = `${nextHeight}px`;
  }, [value, richText]);

  useEffect(() => {
    if (richText) return;
    if (focusToken === undefined || focusToken === 0) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusToken, richText]);

  const effectiveCanSubmit =
    canSubmit ?? (!disabled && !isStreaming && Boolean(value.trim() || attachments.length > 0));

  async function processImageFile(file: File | null | undefined) {
    if (!file || !onAttachImage || disabled || savingAttachment) return;
    setAttachError(null);
    try {
      const loaded = await readImageFile(file);
      await onAttachImage(loaded);
    } catch (err: unknown) {
      setAttachError(err instanceof Error ? err.message : t`Unable to attach image`);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLDivElement>) {
    if (!onAttachImage || disabled || savingAttachment) return;
    if (
      !shouldComposerHandleTransfer({
        richText,
        defaultPrevented: e.defaultPrevented,
        target: e.target,
      })
    ) {
      return;
    }
    const imgFile = extractImageFileFromDataTransfer(e.clipboardData.items, e.clipboardData.files);
    if (imgFile) {
      e.preventDefault();
      void processImageFile(imgFile);
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    // Moving a word or an attachment within the text is the editor's.
    if (!onAttachImage || disabled || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setDragActive(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragActive(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    if (!onAttachImage) return;
    const alreadyPrevented = e.defaultPrevented;
    e.preventDefault();
    setDragActive(false);
    if (disabled || savingAttachment) return;
    if (
      !shouldComposerHandleTransfer({
        richText,
        defaultPrevented: alreadyPrevented,
        target: e.target,
      })
    ) {
      if (
        richText &&
        !alreadyPrevented &&
        isRichFieldEditorTarget(e.target) &&
        e.dataTransfer.files.length > 0 &&
        !extractImageFileFromDataTransfer(e.dataTransfer.items, e.dataTransfer.files)
      ) {
        setAttachError(t`Only PNG, JPEG, or WebP images are supported.`);
      }
      return;
    }
    const imgFile = extractImageFileFromDataTransfer(e.dataTransfer.items, e.dataTransfer.files);
    if (imgFile) {
      void processImageFile(imgFile);
    } else if (e.dataTransfer.files.length > 0) {
      setAttachError(t`Only PNG, JPEG, or WebP images are supported.`);
    }
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (onKeyDownIntercept && onKeyDownIntercept(e)) {
      return;
    }
    if (!onSubmit) return;
    if (
      shouldSubmitOnKeyDown(
        {
          key: e.key,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          isComposing: e.nativeEvent.isComposing,
          keyCode: e.keyCode,
        },
        submitOnEnter,
      )
    ) {
      e.preventDefault();
      if (effectiveCanSubmit) {
        void onSubmit();
      }
    }
  }

  const sketchButton = onSketch ? (
    <Button
      variant="ghost"
      icon={<PenIcon size={15} />}
      disabled={disabled || savingAttachment}
      onClick={onSketch}
      aria-label={t`Add sketch`}
      title={t`Add sketch`}
    />
  ) : null;

  const attachButton =
    onAttachImage && !menuButton ? (
      <Button
        variant="ghost"
        icon={<PaperclipIcon size={15} />}
        busy={savingAttachment}
        disabled={disabled || savingAttachment}
        onClick={() => fileInputRef.current?.click()}
        aria-label={savingAttachment ? t`Attaching…` : t`Attach image`}
        title={t`Attach image (or paste / drop)`}
      />
    ) : null;

  const stopButton =
    isStreaming && onCancelStreaming ? (
      iconSubmit ? (
        <Button
          // With something to send, Send is the main button and Stop steps back.
          variant={effectiveCanSubmit && onSubmit && !hideSubmitButton ? 'secondary' : 'primary'}
          icon={<StopIcon size={14} />}
          onClick={onCancelStreaming}
          aria-label={t({ message: 'Stop', context: 'stop the tutor’s answer' })}
          title={t`Stop reply`}
        />
      ) : (
        <Button variant="secondary" onClick={onCancelStreaming}>
          {t({ message: 'Stop', context: 'stop the tutor’s answer' })}
        </Button>
      )
    ) : null;

  // While an answer streams, Send shows beside Stop only once there is something to send (the
  // caller queues it).
  const submitButton =
    !hideSubmitButton && onSubmit && (!stopButton || effectiveCanSubmit) ? (
      iconSubmit ? (
        <Button
          variant="primary"
          icon={<ArrowUpIcon size={14} />}
          disabled={!effectiveCanSubmit}
          onClick={() => void onSubmit()}
          aria-label={sendLabel}
          title={sendLabel}
        />
      ) : (
        <Button variant="primary" disabled={!effectiveCanSubmit} onClick={() => void onSubmit()}>
          {sendLabel}
        </Button>
      )
    ) : null;

  const actionButton =
    stopButton || submitButton ? (
      <span className="flex items-center gap-2">
        {stopButton}
        {submitButton}
      </span>
    ) : null;

  // Without formatting buttons, `footerLeft` sits on the start side as in the plain composer.
  const footerLeftAtStart = !formatting && Boolean(footerLeft);
  const richToolbarStart =
    sketchButton || attachButton || footerLeftAtStart ? (
      <>
        {sketchButton}
        {attachButton}
        {footerLeftAtStart ? <div className="ms-1 min-w-0">{footerLeft}</div> : null}
      </>
    ) : undefined;

  const richToolbarEnd =
    (footerLeft && !footerLeftAtStart) || footerRight || actionButton ? (
      <>
        {footerLeft && !footerLeftAtStart ? <div className="min-w-0">{footerLeft}</div> : null}
        {footerRight}
        {actionButton}
      </>
    ) : undefined;

  const answerFrame = richText && frame === 'answer';
  const frameClass = answerFrame
    ? `rounded-control px-3.5 pt-3 pb-2 ring-1 transition-shadow ${
        dragActive
          ? 'bg-chosen-place ring-2 ring-nuqta'
          : disabled
            ? 'bg-off ring-transparent'
            : 'ring-edge focus-within:ring-2 focus-within:ring-nuqta'
      }`
    : isFloating
      ? `@container fairuz-sheet chat-sheet ${dragActive ? 'bg-chosen-place' : ''}`
      : `@container rounded-sheet ring-1 transition-shadow ${
          dragActive
            ? 'bg-chosen-place ring-2 ring-nuqta'
            : disabled
              ? 'bg-stone-50 ring-stone-300'
              : 'bg-white ring-edge focus-within:ring-nuqta'
        }`;

  return (
    <div className="relative">
      {topSlot}

      <div
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={frameClass}
      >
        {onAttachImage ? (
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              void processImageFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        ) : null}

        {/* Pictures beside an answer; in a chat they stand in the text. */}
        {attachments.length > 0 ? (
          <div className={`flex flex-wrap gap-2 ${answerFrame ? 'pb-2' : 'px-2.5 pt-2.5'}`}>
            {attachments.map((att) => {
              const label =
                att.label ??
                (att.kind === 'ink'
                  ? t({ message: 'Sketch', context: 'attachment' })
                  : t({ message: 'Image', context: 'attachment' }));
              return (
                <div
                  key={att.id}
                  className="group relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-white"
                >
                  {att.previewUrl ? (
                    <img src={att.previewUrl} alt={label} className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-2xs text-stone-500">
                      {label}
                    </span>
                  )}
                  {onRemoveAttachment ? (
                    <Button
                      variant="ghost"
                      icon={<CloseIcon size={11} />}
                      aria-label={t({
                        message: `Remove ${ph({ attachment: label })}`,
                        comment:
                          'Removes an attachment from the message; {attachment} is its name, e.g. “Image” or “Your sketch”',
                      })}
                      title={t`Remove`}
                      onClick={() => onRemoveAttachment(att.id)}
                      className="is-floating absolute end-1 top-1 size-5.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {richText ? (
          <RichField
            value={value}
            onChange={onChange}
            placeholder={dragActive ? t`Drop image to attach…` : fieldPlaceholder}
            disabled={disabled}
            minRows={minRows}
            maxHeightClass={maxHeightClass}
            focusToken={focusToken}
            ariaLabel={ariaLabel}
            toolbar="bottom"
            formatting={!answerFrame && formatting}
            submitOnEnter={submitOnEnter}
            mentions={mentions}
            attachmentsRef={attachmentsRef}
            slashCommands={slashCommands}
            slashGroups={slashGroups}
            menuButton={menuButton}
            onCancel={onCancel}
            variant={answerFrame ? 'prose' : 'ui'}
            toolbarStart={answerFrame ? undefined : richToolbarStart}
            toolbarEnd={richToolbarEnd}
            className={`${answerFrame ? '' : isFloating ? 'px-5 pt-3.5 pb-2' : 'px-3 pt-2.5 pb-1.5'} [&_[role=toolbar]]:-mx-1.5`}
            onSubmit={
              onSubmit
                ? () => {
                    if (effectiveCanSubmit) void onSubmit();
                  }
                : undefined
            }
            onPasteImage={onAttachImage ? (file) => void processImageFile(file) : undefined}
            onSketch={
              onSketch
                ? () => {
                    if (!disabled && !savingAttachment) onSketch();
                  }
                : undefined
            }
            onPickImage={
              onAttachImage
                ? () => {
                    if (!disabled && !savingAttachment) fileInputRef.current?.click();
                  }
                : undefined
            }
          />
        ) : (
          <>
            <textarea
              ref={textareaRef}
              rows={minRows}
              value={value}
              disabled={disabled}
              dir="auto"
              aria-label={ariaLabel}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={dragActive ? t`Drop image to attach…` : fieldPlaceholder}
              className={`${maxHeightClass} w-full resize-none overflow-y-auto bg-transparent px-3 pt-2.5 pb-1 text-sm leading-relaxed text-stone-900 outline-none placeholder:text-stone-500 disabled:text-stone-500`}
            />

            {/* Compact Footer Action Bar */}
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
              {/* Both sides may shrink: in a narrow pane the model name truncates and footerLeft
                  collapses (container queries on the card) instead of the two overlapping. */}
              <div className="flex min-w-0 shrink items-center gap-0.5 text-stone-500">
                {sketchButton}
                {attachButton}
                {footerLeft ? <div className="ms-1 min-w-0">{footerLeft}</div> : null}
              </div>

              <div className="flex min-w-0 shrink-[2] items-center justify-end gap-1.5">
                {footerRight}
                {actionButton}
              </div>
            </div>
          </>
        )}
      </div>

      {attachError ? <p className="mt-1 px-1 text-2xs text-red-700">{attachError}</p> : null}
    </div>
  );
}
