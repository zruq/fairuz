import {
  Button,
  changeItem,
  definePlugin,
  type ItemViewProps,
  TextField,
  type Translated,
  useWords,
} from 'fairuz';
import { type FormEvent, useState } from 'react';
import './plugin.css';

/** What a list saves. */
interface List {
  lines: string[];
}

const linesOf = (list: List | null) => list?.lines ?? [];

export default definePlugin({
  items: {
    list: {
      version: 1,
      View: ListView,
      // What the tutor reads of it.
      toMarkdown: ({ lines }: List) => lines.map((line) => `- ${line}`).join('\n'),
      isEmpty: ({ lines }: List) => lines.length === 0,
    },
  },
  // The button beside a passage that is selected in a file.
  selection: {
    add: {
      run: async ({ text, projectId }) => {
        await changeItem<List>({ kind: 'list', projectId, latest: true }, (list) => ({
          lines: [...linesOf(list), text],
        }));
      },
    },
  },
  // What the tutor can do. It is told what this returns, or what it throws.
  tools: {
    new_plugin_add: async ({ lines, title }: { lines: string[]; title?: string }, core) => {
      const which = title ? { title } : { latest: true as const };
      const list = await core.change<List>({ kind: 'list', ...which }, (before) => ({
        lines: [...linesOf(before), ...lines],
      }));
      return `Added ${lines.length} lines to “${list.title}”.`;
    },
  },
});

const words = {
  line: { en: 'New line', fr: 'Nouvelle ligne', ar: 'سطر جديد' },
  add: { en: 'Add', fr: 'Ajouter', ar: 'أضف' },
  remove: { en: 'Delete', fr: 'Supprimer', ar: 'احذف' },
} satisfies Record<string, Translated>;

/** What is half typed, by list: a view ends whenever another tab comes to the front. */
const drafts = new Map<string, string>();

/** A list in its tab. */
function ListView({ item, data, readOnly, onChange }: ItemViewProps<List>) {
  const { say } = useWords();
  const [lines, setLines] = useState(linesOf(data));
  const [draft, setDraft] = useState(drafts.get(item.id) ?? '');

  const type = (text: string) => {
    drafts.set(item.id, text);
    setDraft(text);
  };
  const change = (next: string[]) => {
    setLines(next);
    onChange(() => ({ lines: next }));
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    change([...lines, draft.trim()]);
    type('');
  };

  return (
    <div className="new-plugin-list">
      {readOnly ? null : (
        <form onSubmit={add}>
          <TextField
            label={say(words.line)}
            placeholder={say(words.line)}
            value={draft}
            onChange={type}
          />
          <Button type="submit" variant="primary" icon="add" disabled={!draft.trim()}>
            {say(words.add)}
          </Button>
        </form>
      )}
      <ul>
        {lines.map((line, i) => (
          // Two lines can be the same, and nothing else tells them apart.
          <li key={i} dir="auto">
            <span>{line}</span>
            {readOnly ? null : (
              <Button
                variant="ghost"
                icon="delete"
                aria-label={say(words.remove)}
                title={say(words.remove)}
                onClick={() => change(lines.filter((_, at) => at !== i))}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
