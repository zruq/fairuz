import { t as tNow } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  InputRule,
  Node,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { useEffect, useId, useRef, useState } from 'react';
import { mermaidSvg } from '../../../lib/mermaid-svg.ts';
import { isFindShortcut } from '../../../lib/shortcuts.ts';
import { Button } from '../../ui/button.tsx';

function MermaidBlockView({ node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const { t } = useLingui();
  const source = typeof node.attrs.source === 'string' ? node.attrs.source : '';
  const [editing, setEditing] = useState(!source.trim());
  const [draft, setDraft] = useState(source);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rawId = useId();
  const safeId = `fairuz-note-mmd-${rawId.replace(/[^A-Za-z0-9_-]/g, '')}`;

  useEffect(() => {
    setDraft(source);
  }, [source]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  useEffect(() => {
    const trimmed = source.trim();
    if (!trimmed) {
      setSvg(null);
      setError(null);
      return;
    }
    let active = true;
    setError(null);
    void mermaidSvg(safeId, trimmed)
      .then((rendered) => {
        if (active) setSvg(rendered);
      })
      .catch((err: unknown) => {
        if (active) {
          setSvg(null);
          setError(err instanceof Error ? err.message : tNow`Unable to render Mermaid diagram`);
        }
      });
    return () => {
      active = false;
    };
  }, [safeId, source]);

  function commit() {
    const trimmed = draft.trim();
    if (!trimmed) {
      deleteNode();
      return;
    }
    updateAttributes({ source: draft.trimEnd() });
    setEditing(false);
  }

  return (
    <NodeViewWrapper
      as="div"
      dir="ltr"
      contentEditable={false}
      className={`fairuz-mermaid-box fairuz-note-diagram my-4 ${selected || editing ? 'border-nuqta' : ''}`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-2xs font-medium text-stone-500">
          <Trans context="note block">Diagram</Trans>
        </span>
        <Button variant="ghost" onClick={() => (editing ? commit() : setEditing(true))}>
          {editing ? t({ message: 'Preview', context: 'diagram' }) : t`Edit source`}
        </Button>
      </div>

      {editing ? (
        <textarea
          ref={textareaRef}
          dir="ltr"
          rows={5}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          // The note can give way to something else before they are done.
          onBlur={() => {
            if (draft.trim()) updateAttributes({ source: draft.trimEnd() });
          }}
          onKeyDown={(e) => {
            if (isFindShortcut(e.nativeEvent)) return;
            e.stopPropagation();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              commit();
            }
          }}
          placeholder={'flowchart LR\n  A[Concept] --> B[Application]'}
          aria-label={t`Mermaid diagram source`}
          className="fairuz-field block w-full resize-y font-mono text-xs"
        />
      ) : error ? (
        <div className="space-y-1">
          <p className="text-2xs text-amber-700">
            <Trans comment="error is a technical message from the Mermaid renderer">
              Mermaid preview unavailable ({error})
            </Trans>
          </p>
          <pre data-words="" className="m-0 overflow-x-auto text-2xs text-stone-700">
            {source}
          </pre>
        </div>
      ) : svg ? (
        <div data-words="" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="text-2xs text-stone-500">
          <Trans>Rendering diagram…</Trans>
        </p>
      )}
    </NodeViewWrapper>
  );
}

export const MermaidBlock = Node.create({
  name: 'mermaidBlock',
  // Above StarterKit's code block (100), whose ```lang input rule would otherwise match first.
  priority: 110,
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      source: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-source') ?? '',
        renderHTML: (attrs) => ({ 'data-source': String(attrs.source ?? '') }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-mermaid-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-mermaid-block': 'true' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidBlockView);
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^```mermaid\s$/,
        handler: ({ state, range }) => {
          state.tr.replaceWith(
            range.from,
            range.to,
            this.type.create({ source: 'flowchart LR\n  A --> B' }),
          );
        },
      }),
    ];
  },
});
