import type { MarginNote } from '@fairuz/contracts';
import type { ItemWithData } from 'fairuz';
import type { MarginNote as NoteOfPlugin } from 'fairuz/next';
import { type ComponentProps, Fragment, useState } from 'react';
import { useItemsWithData } from '../../plugins/api/items.ts';
import { marginNotesOf } from '../../plugins/items/item-content.ts';
import { useTutor } from '../../plugins/items/use-tutor.tsx';
import type { ItemData, ItemKind, Plugin } from '../../plugins/plugin.ts';
import { PluginPart } from '../../plugins/plugin-part.tsx';
import { usePlugins } from '../../plugins/use-plugins.ts';
import { useMarginNotesData } from '../../state/margin-notes.ts';
import { useItemsOfPlugin } from '../../state/plugin-items.ts';
import { LearnersWords, MarginNoteCard, MarginNoteText, NoteWords } from './margin-note-card.tsx';

type Card = Omit<ComponentProps<typeof MarginNoteCard>, 'children'>;

interface Props {
  cropId: string;
  projectId: string;
  note: MarginNote;
  card: Card;
  onClose: () => void;
}

/** A note of an item of a plugin, which the plugin can draw itself. */
export function PluginNote(props: Props) {
  const plugin = usePlugins().find(({ id }) => id === props.note.pluginId);
  const isDrawn = Object.values(plugin?.items ?? {}).some((kind) => kind.next?.NoteView);
  return plugin && isDrawn ? <DrawnNotes plugin={plugin} {...props} /> : <InWords {...props} />;
}

const InWords = ({ note, card }: Pick<Props, 'note' | 'card'>) => (
  <MarginNoteCard {...card} pluginId={note.pluginId}>
    <MarginNoteText note={note} />
  </MarginNoteCard>
);

interface Shown {
  item: ItemWithData & { data: ItemData };
  kind: ItemKind;
  note: NoteOfPlugin & { text: string };
}

function DrawnNotes({
  plugin,
  cropId,
  projectId,
  note,
  card,
  onClose,
}: Props & { plugin: Plugin }) {
  const { notes, isError } = useMarginNotesData(projectId);
  // They are asked for with the first note that is opened.
  const saved = useItemsOfPlugin(plugin.id, true);
  const items = useItemsWithData(plugin, { projectId });
  const here = (notes ?? []).filter((one) => one.cropId === cropId);
  const shown = here.flatMap(({ itemId, noteId }): Shown[] => {
    const item = items.find(({ id }) => id === itemId);
    const kind = item && plugin.items?.[item.kind];
    const found = kind && item.data && marginNotesOf(kind, item.data).notes.get(noteId);
    const text = found?.saved.text;
    if (!found || !text) return [];
    return [{ item: { ...item, data: item.data! }, kind, note: { ...found.given, text } }];
  });
  const keys = shown.map((one) => keyOf(one.item.id, one.note.id));
  /** The notes that were here since the card was opened. */
  const [seen, setSeen] = useState<readonly string[]>([]);
  const isNew = keys.some((key) => !seen.includes(key));
  if (isNew) setSeen([...new Set([...seen, ...keys])]);

  if (isError || saved.isError) return <InWords note={note} card={card} />;
  if (!notes || saved.isPending) return null;
  // One that was here goes with what a button in it did, and its mark a moment later. Any other can't
  // be drawn: only a newer version of the plugin can read its item, or gives it another id by now.
  const isMissing = here.some(({ itemId, noteId }) => {
    const key = keyOf(itemId, noteId);
    return !keys.includes(key) && !seen.includes(key);
  });
  if (isMissing) return <InWords note={note} card={card} />;
  // Two items can say the same thing about the same words.
  const once = [...Map.groupBy(shown, (one) => one.note.text).values()].map(([first]) => first!);
  if (once.length === 0 && !note.said) return null;
  return (
    <MarginNoteCard
      {...card}
      pluginId={plugin.id}
      isDrawn={once.some(({ kind }) => kind.next?.NoteView)}
    >
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-stone-900">
        {once.length === 0 ? <NoteWords>{note.text}</NoteWords> : null}
        {once.map((one) => (
          <Fragment key={`${one.item.id} ${one.note.id}`}>
            {one.kind.next?.NoteView ? (
              <PluginPart pluginId={plugin.id}>
                <Drawn {...one} pluginId={plugin.id} onClose={onClose} />
              </PluginPart>
            ) : (
              <NoteWords>{one.note.text}</NoteWords>
            )}
          </Fragment>
        ))}
      </div>
      <LearnersWords>{note.said}</LearnersWords>
    </MarginNoteCard>
  );
}

const keyOf = (itemId: string, noteId: string) => JSON.stringify([itemId, noteId]);

function Drawn({
  item: { data, ...item },
  kind,
  note,
  pluginId,
  onClose,
}: Shown & { pluginId: string; onClose: () => void }) {
  const { id: itemId, projectId } = item;
  const { tutor, watch, notice } = useTutor({
    pluginId,
    projectId,
    item: null,
    about: { itemId, text: note.text },
  });
  const NoteView = kind.next!.NoteView!;
  return (
    <div>
      <div className="contents" {...watch}>
        <NoteView item={item} data={data} note={note} tutor={tutor} close={onClose} />
      </div>
      {/* It lies over a tab. There is no room for that here. */}
      {notice ? <div className="relative h-14">{notice}</div> : null}
    </div>
  );
}
