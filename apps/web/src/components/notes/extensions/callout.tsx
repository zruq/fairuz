import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import {
  Node,
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
  mergeAttributes,
} from '@tiptap/react';
import { BulbIcon, InfoIcon, WarningIcon } from '../../ui/icons.tsx';

export type CalloutTone = 'note' | 'tip' | 'warning';

const TONE_ORDER: CalloutTone[] = ['note', 'tip', 'warning'];

/** The tone button's label and tooltip; clicking cycles note → tip → warning → note. */
const TONE_BUTTON_TEXT = {
  note: msg`Note (switch to tip)`,
  tip: msg`Tip (switch to warning)`,
  warning: msg`Warning (switch to note)`,
} satisfies Record<CalloutTone, MessageDescriptor>;

const TONE_STYLES: Record<CalloutTone, string> = {
  note: 'bg-stone-100/80',
  tip: 'bg-chosen-wide',
  warning: 'bg-amber-50',
};

const TONE_ICON_STYLES: Record<CalloutTone, string> = {
  note: 'text-stone-500 hover:bg-tint hover:text-tint-words',
  tip: 'text-indigo-700 hover:bg-tint hover:text-chosen-words',
  warning: 'text-amber-700 hover:bg-amber-100 hover:text-amber-900',
};

const TONE_ICONS: Record<CalloutTone, typeof InfoIcon> = {
  note: InfoIcon,
  tip: BulbIcon,
  warning: WarningIcon,
};

function CalloutView({ node, updateAttributes }: ReactNodeViewProps) {
  const { t } = useLingui();
  const rawTone = node.attrs.tone;
  const tone: CalloutTone =
    rawTone === 'tip' || rawTone === 'warning' || rawTone === 'note' ? rawTone : 'note';
  const next = TONE_ORDER[(TONE_ORDER.indexOf(tone) + 1) % TONE_ORDER.length] ?? 'note';
  const Icon = TONE_ICONS[tone];

  return (
    <NodeViewWrapper
      as="div"
      dir="auto"
      data-callout={tone}
      className={`fairuz-callout my-4 flex items-start gap-2 rounded-xl py-2.5 ps-2 pe-4 ${TONE_STYLES[tone]}`}
    >
      <button
        type="button"
        contentEditable={false}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => updateAttributes({ tone: next })}
        aria-label={t(TONE_BUTTON_TEXT[tone])}
        title={t(TONE_BUTTON_TEXT[tone])}
        className={`mt-[0.2em] grid size-6 shrink-0 cursor-pointer place-items-center rounded-control transition-colors ${TONE_ICON_STYLES[tone]}`}
      >
        <Icon size={16} />
      </button>
      <NodeViewContent className="fairuz-callout-body min-w-0 flex-1" />
    </NodeViewWrapper>
  );
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      tone: {
        default: 'note' as CalloutTone,
        parseHTML: (el) => {
          const val = el.getAttribute('data-callout');
          return val === 'tip' || val === 'warning' ? val : 'note';
        },
        renderHTML: (attrs) => ({ 'data-callout': String(attrs.tone ?? 'note') }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
});
