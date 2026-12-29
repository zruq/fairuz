import { useLingui } from '@lingui/react/macro';
import { NodeSelection, PluginKey } from '@tiptap/pm/state';
import { type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTextMenu } from '../../state/text-menu.ts';
import { ToChatButton } from '../chat/to-chat.tsx';
import {
  BoldIcon,
  CheckIcon,
  CodeIcon,
  HighlightIcon,
  InlineMathIcon,
  ItalicIcon,
  LinkIcon,
  StrikeIcon,
  UnlinkIcon,
} from '../ui/icons.tsx';
import { insertInlineMath } from './note-blocks.ts';
import { MOD, ToolButton, ToolDivider } from './note-toolbar.tsx';
import { Button } from '../ui/button.tsx';

/** Adds a scheme to bare domains ("example.com" → "https://example.com"). */
export function normalizeHref(raw: string): string {
  const href = raw.trim();
  if (!href) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('/'))
    return href;
  return `https://${href}`;
}

/** Whether text is selected that the menu is for, and no other menu is open for it. */
function hasTextToFormat(editor: Editor): boolean {
  const { selection } = editor.state;
  if (!editor.isEditable || selection.empty || selection instanceof NodeSelection) return false;
  if (useTextMenu.getState().clicked || editor.isActive('codeBlock')) return false;
  return editor.view.hasFocus();
}

/**
 * Formatting that follows a text selection, plus a link field.
 *
 * `floating` is for editors inside small scroll boxes or cards (RichField): by default Tiptap
 * mounts the menu next to the editor with `position: absolute`, where an `overflow` ancestor clips
 * it and a card's stacking context traps it. Floating mounts it in its own container on
 * `document.body` (a container, not the body itself, so the menu's blur check still hides it when
 * focus moves elsewhere), positions it `fixed` above cards, and follows inner scroll panes.
 */
export function NoteBubbleMenu({
  editor,
  linkEditing,
  onLinkEditingChange,
  onToChat,
  floating = false,
}: {
  editor: Editor;
  linkEditing: boolean;
  onLinkEditingChange: (open: boolean) => void;
  /** Puts what is selected in the message box of a chat. */
  onToChat?: () => void;
  floating?: boolean;
}) {
  const { t } = useLingui();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      highlight: e.isActive('highlight'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
    }),
  });
  const linkEditingRef = useRef(linkEditing);
  linkEditingRef.current = linkEditing;
  const pluginKey = useRef(new PluginKey('noteBubbleMenu')).current;

  const portalHost = useMemo(() => {
    if (!floating || typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.setAttribute('data-bubble-menu-host', 'true');
    return el;
  }, [floating]);

  useEffect(() => {
    if (!portalHost) return;
    document.body.appendChild(portalHost);
    return () => portalHost.remove();
  }, [portalHost]);

  // The menu follows `window` scrolls only; a floating one also follows inner scroll panes.
  useEffect(() => {
    if (!floating || editor.isDestroyed) return;
    let rafId: number | null = null;
    const onScroll = () => {
      if (editor.isDestroyed || rafId !== null) return;
      if (editor.state.selection.empty && !linkEditingRef.current) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!editor.isDestroyed) {
          editor.view.dispatch(
            editor.state.tr.setMeta(pluginKey, 'updatePosition').setMeta('addToHistory', false),
          );
        }
      });
    };
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [editor, floating, pluginKey]);

  const options = useMemo(
    () => ({
      ...(floating ? { strategy: 'fixed' as const } : {}),
      placement: 'top' as const,
      offset: 8,
      flip: true,
      shift: { padding: 8 },
    }),
    [floating],
  );

  // The menu re-checks `shouldShow` only on editor transactions, so nudge it when the link field
  // opens (even with no selection, from the toolbar) and when it closes elsewhere.
  useEffect(() => {
    if (editor.isDestroyed) return;
    if (linkEditing) editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'show'));
    else if (!editor.view.hasFocus())
      editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'hide'));
  }, [editor, linkEditing, pluginKey]);

  // A right click selects a misspelled word, and its menu opens where this would stand.
  const hasTextMenu = useTextMenu((s) => s.clicked !== null);
  useEffect(() => {
    if (!hasTextMenu || editor.isDestroyed || !editor.view.hasFocus()) return;
    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'hide'));
    return () => {
      // Not for the moment before the words are replaced or cut.
      window.setTimeout(() => {
        if (!editor.isDestroyed && hasTextToFormat(editor))
          editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'show'));
      }, 150);
    };
  }, [editor, hasTextMenu, pluginKey]);

  return (
    <BubbleMenu
      editor={editor}
      pluginKey={pluginKey}
      appendTo={portalHost ? () => portalHost : undefined}
      options={options}
      shouldShow={() => linkEditingRef.current || hasTextToFormat(editor)}
      className={floating ? 'z-50' : 'z-40'}
    >
      {/* Portaled menus still bubble React events: keep clicks from reaching a host card's
          outside-click handler (the PDF reader closes the highlight on pointerdown). */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="fairuz-sheet flex items-center gap-0.5 p-1"
      >
        {linkEditing ? (
          <LinkField
            initial={state.href}
            hasLink={state.link}
            onSubmit={(href) => {
              if (href && editor.state.selection.empty && !editor.isActive('link')) {
                // Nothing selected: insert the address itself as the link text.
                editor
                  .chain()
                  .focus()
                  .insertContent({
                    type: 'text',
                    text: href,
                    marks: [{ type: 'link', attrs: { href } }],
                  })
                  .run();
              } else {
                const chain = editor.chain().focus().extendMarkRange('link');
                if (href) chain.setLink({ href }).run();
                else chain.unsetLink().run();
              }
              onLinkEditingChange(false);
            }}
            onCancel={() => {
              onLinkEditingChange(false);
              editor.commands.focus();
            }}
          />
        ) : (
          <>
            <ToolButton
              label={t({ message: 'Bold', context: 'note toolbar' })}
              shortcut={`${MOD}B`}
              active={state.bold}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <BoldIcon size={16} />
            </ToolButton>
            <ToolButton
              label={t({ message: 'Italic', context: 'note toolbar' })}
              shortcut={`${MOD}I`}
              active={state.italic}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              <ItalicIcon size={16} />
            </ToolButton>
            <ToolButton
              label={t`Strikethrough`}
              active={state.strike}
              onClick={() => editor.chain().focus().toggleStrike().run()}
            >
              <StrikeIcon size={16} />
            </ToolButton>
            <ToolButton
              label={t({ message: 'Highlight', context: 'note toolbar' })}
              active={state.highlight}
              onClick={() => editor.chain().focus().toggleHighlight().run()}
            >
              <HighlightIcon size={16} />
            </ToolButton>
            <ToolButton
              label={t`Inline code`}
              shortcut={`${MOD}E`}
              active={state.code}
              onClick={() => editor.chain().focus().toggleCode().run()}
            >
              <CodeIcon size={16} />
            </ToolButton>
            <ToolDivider />
            <ToolButton
              label={state.link ? t`Edit link` : t({ message: 'Link', context: 'note toolbar' })}
              active={state.link}
              onClick={() => onLinkEditingChange(true)}
            >
              <LinkIcon size={16} />
            </ToolButton>
            <ToolButton label={t`Inline equation`} onClick={() => insertInlineMath(editor)}>
              <InlineMathIcon size={16} />
            </ToolButton>
            {onToChat ? (
              <>
                <ToolDivider />
                <ToChatButton
                  // As the others here: the words stay selected.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onToChat();
                    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, 'hide'));
                  }}
                />
              </>
            ) : null}
          </>
        )}
      </div>
    </BubbleMenu>
  );
}

function LinkField({
  initial,
  hasLink,
  onSubmit,
  onCancel,
}: {
  initial: string;
  hasLink: boolean;
  onSubmit: (href: string) => void;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <form
      className="flex items-center gap-0.5 ps-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(normalizeHref(value));
      }}
    >
      <LinkIcon size={14} className="shrink-0 text-tool" />
      <input
        ref={inputRef}
        dir="ltr"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        onBlur={(e) => {
          if (!e.currentTarget.form?.contains(e.relatedTarget as Node | null)) onCancel();
        }}
        placeholder={t`Paste or type a link`}
        aria-label={t`Link address`}
        className="h-7 w-56 max-w-[calc(100vw-6rem)] bg-transparent px-1 text-sm text-stone-900 outline-none placeholder:text-stone-500"
      />
      <Button
        variant="ghost"
        icon={<CheckIcon size={16} />}
        type="submit"
        aria-label={t`Apply link`}
        title={t`Apply link (Enter)`}
      />
      {hasLink ? (
        <Button
          variant="ghost"
          icon={<UnlinkIcon size={16} />}
          aria-label={t`Remove link`}
          title={t`Remove link`}
          onClick={() => onSubmit('')}
        />
      ) : null}
    </form>
  );
}
