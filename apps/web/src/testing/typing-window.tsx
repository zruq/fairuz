import type { RuntimeBootstrap } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
// Lazy in the app. Loaded here, it takes no time of the test's own clock.
import '../components/notes/append-to-saved-note.ts';
import '../components/notes/words-since.ts';
import { NoteStage } from '../components/notes/note-stage.tsx';
import { HighlightNote } from '../components/pdf/highlight-note.tsx';
import { i18n } from '../i18n/i18n.ts';
import { ItemStage } from '../plugins/items/item-stage.tsx';
import type { ItemData, ItemViewProps } from '../plugins/plugin.ts';
import { replacePlugins } from '../plugins/plugins.ts';
import { carryCards, notable } from '../plugins/testing/deck.tsx';
import '../plugins/tools/tool-calls.ts';
import { createServerFollower } from '../state/follow-server.ts';
import { createAppQueryClient } from '../state/query-client.ts';
import { queryKeys } from '../state/query-keys.ts';
import { saveAndClose } from '../state/save-before-close.ts';
import {
  useAddToHighlightMutation,
  useAppendNodesToNotePageMutation,
  useDeleteCropMutation,
  useNotePagesData,
} from '../state/use-workbench-data.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import type { Written } from './slow-server.ts';

/** A tab of its own, or the note beside the file it is on. */
/** `moved` is a tab with a note that was on the highlight before. */
export type Place = 'tab' | 'reader' | 'moved';

export const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);

/** Each card is a word, written in a field. */
function wordsPlugin(canShow: boolean) {
  function WordsView({ data, onChange, onReady }: ItemViewProps) {
    const cards = (data?.cards as string[] | undefined) ?? [];
    const [text, setText] = useState(() => cards.join(' '));
    const now = useRef(text);
    const put = (next: string) => {
      now.current = next;
      setText(next);
    };
    useEffect(() => {
      const show = (after: ItemData, before: ItemData | null) => {
        const shown = carryCards({ cards: wordsIn(now.current) }, before, after);
        put(shown.cards.join(' '));
        return shown;
      };
      onReady(canShow ? { show } : {});
      return () => onReady(null);
    }, [onReady]);
    return (
      <textarea
        aria-label="Words"
        value={text}
        onChange={({ target }) => {
          put(target.value);
          onChange(() => ({ cards: wordsIn(target.value) }));
        }}
      />
    );
  }
  const deck = { ...notable.items!.deck!, View: WordsView };
  const add = notable.tools!.flashcards_add!;
  /** Answers with what is there now. */
  const run: typeof add.run = async (input, core) => {
    await add.run(input, core);
    return (input as { cards: string[] }).cards.join(' ');
  };
  return { ...notable, items: { deck }, tools: { flashcards_add: { ...add, run } } };
}

/**
 * The window of the app, as far as one thing is written in it. For tests by a made-up clock: what is
 * here has to be loaded anew for each window, or it still knows what the last one had open.
 */
export function openWindow(
  written: Written,
  options: {
    canShow: boolean;
    getBootstrap: () => RuntimeBootstrap;
    reload: () => void;
  },
) {
  replacePlugins([wordsPlugin(options.canShow)]);
  const getBootstrap = async () => options.getBootstrap();
  window.fairuz = { getBootstrap } as typeof window.fairuz;
  const queryClient = createAppQueryClient({ onError: () => undefined });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let show: (places: readonly Place[]) => void = () => undefined;
  let append: (words: string) => Promise<unknown> = () => Promise.reject(new Error('Not open.'));
  let saveReply = append;
  let removeHighlight: (keepNote: boolean) => Promise<unknown> = () => append('');
  let setNoteAsked: (isAsked: boolean) => void = () => undefined;

  function Places() {
    const [places, setPlaces] = useState<readonly Place[]>([]);
    show = setPlaces;
    const [isNoteAsked, setAsked] = useState(true);
    setNoteAsked = setAsked;
    const { projectId, highlight, item } = written;
    const { notePages } = useNotePagesData(projectId);
    const attached = notePages.find(({ anchor }) => anchor && anchor.cropId === highlight?.crop.id);
    const note = attached ?? notePages.find(({ id }) => id === written.notePageId);
    const moved = notePages.find(({ anchor }) => highlight && !anchor);
    const appendNodes = useAppendNodesToNotePageMutation();
    append = async (words) => {
      if (!note) throw new Error('There is no note yet.');
      const nodes = [{ type: 'paragraph', content: [{ type: 'text', text: words }] }];
      await appendNodes.mutateAsync({ notePage: note, nodes });
    };
    const addToHighlight = useAddToHighlightMutation();
    saveReply = (words) => {
      const nodes = [{ type: 'paragraph', content: [{ type: 'text', text: words }] }];
      return addToHighlight.mutateAsync({ cropId: highlight!.crop.id, nodes, notice: 'Saved.' });
    };
    const deleteCrop = useDeleteCropMutation();
    removeHighlight = async (keepNote) => {
      await deleteCrop.mutateAsync({ crop: highlight!.crop, keepNote });
      close('reader');
    };
    const close = (place: Place) => setPlaces((open) => open.filter((one) => one !== place));
    return (
      <>
        {highlight && places.includes('reader') ? (
          <HighlightNote
            {...highlight}
            attachedNote={attached ?? null}
            intent={isNoteAsked ? 'write' : null}
            onIntentTaken={() => undefined}
            onClose={() => close('reader')}
            onJumpToPage={() => undefined}
          />
        ) : null}
        <main>
          {places.includes('tab') && note ? (
            <NoteStage notePageId={note.id} onClose={() => close('tab')} />
          ) : null}
          {places.includes('moved') && moved ? (
            <NoteStage notePageId={moved.id} onClose={() => close('moved')} />
          ) : null}
          {places.includes('tab') && item ? (
            <ItemStage itemId={item.id} onClose={() => close('tab')} />
          ) : null}
        </main>
      </>
    );
  }

  const follow = createServerFollower({
    getClient: () => workbenchStore.getState().rpcClient,
    getBootstrap,
    reload: options.reload,
  });
  follow({ phase: 'ready', server: 1 });
  void workbenchStore.getState().connectOnce(queryClient);
  root.render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <Places />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return {
    host,
    show: (places: readonly Place[]) => show(places),
    /** Whether it has read what there is, and which plugins are on. It asks for that only once. */
    hasLists: () =>
      [
        queryKeys.notePages(written.projectId),
        queryKeys.pluginItems(written.projectId),
        queryKeys.settings,
      ].every((key) => ['success', undefined].includes(queryClient.getQueryState(key)?.status)),
    /** Puts something in the note from elsewhere, such as a passage of the file. */
    append: (words: string) => append(words),
    /** Saves a reply of a chat about the highlight in its note, as when it has none yet. */
    saveReply: (words: string) => saveReply(words),
    removeHighlight: (keepNote = false) => removeHighlight(keepNote),
    /** “Note” in the bar of the highlight. It is pressed at the start; to press it again, let go first. */
    setNoteAsked: (isAsked: boolean) => setNoteAsked(isAsked),
    /** What the shell says about the server. */
    follow,
    close: saveAndClose,
    /** The page is gone. */
    leave: () => {
      root.unmount();
      host.remove();
    },
  };
}
