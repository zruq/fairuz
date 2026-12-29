// @vitest-environment jsdom
import { type MessageStep, NotePageSchema } from '@fairuz/contracts';
import { expect, it, vi } from 'vite-plus/test';
import type { Plugin } from '../../plugins/plugin.ts';
import { flashcards } from '../../plugins/testing/deck.tsx';
import { deckItem, setUpWindow, show } from '../../plugins/testing/window.tsx';
import { MadeItems, WrittenNotes } from './saved-items.tsx';

/** The same with a cover, as what is to be read has. */
const covered: Plugin = {
  ...flashcards,
  items: { deck: { ...flashcards.items!.deck!, hasCover: true } },
};
setUpWindow([covered]);

const step = (toolName: string, id: string, more: Partial<MessageStep> = {}): MessageStep => ({
  toolName,
  input: {},
  isError: false,
  target: { kind: 'plugin_item', id },
  ...more,
});

it('has a row for each item that a plugin made in the reply, which opens it', async () => {
  const onOpen = vi.fn();
  const verbs = deckItem({ id: 'pi_verbs' });
  const t = await show(
    [verbs],
    <MadeItems
      steps={[
        step('mcp__fairuz__flashcards_add', 'pi_verbs'),
        step('flashcards_add', 'pi_verbs'),
        step('flashcards_add', 'pi_deleted'),
        step('flashcards_add', 'pi_failed', { isError: true }),
        // Only looked at.
        step('read_plugin_item', 'pi_other'),
      ]}
      items={[verbs, deckItem({ id: 'pi_other' }), deckItem({ id: 'pi_failed' })]}
      onOpen={onOpen}
    />,
  );
  const rows = [...t.host.querySelectorAll('button')];
  expect(rows.map(({ textContent }) => textContent)).toEqual(['VerbsOpenDeck']);
  rows[0]!.click();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith('pi_verbs');
});

it('has a row for each note that the tutor wrote in, which opens it', async () => {
  const onOpen = vi.fn();
  const note = (id: string, title: string) =>
    NotePageSchema.parse({ id, projectId: 'p', title, createdAt: 'x', updatedAt: 'x' });
  const wrote = (id: string, more: Partial<MessageStep> = {}) =>
    step('append_to_note', id, { target: { kind: 'note', id }, ...more });
  const t = await show(
    [],
    <WrittenNotes
      steps={[
        wrote('np_1'),
        { ...wrote('np_1'), toolName: 'mcp__fairuz__append_to_note' },
        wrote('np_deleted'),
        wrote('np_2', { isError: true }),
        // Only read.
        { ...wrote('np_2'), toolName: 'read_note' },
      ]}
      notes={[note('np_1', 'Summary of chapter 3'), note('np_2', 'Mine')]}
      onOpen={onOpen}
    />,
  );
  const rows = [...t.host.querySelectorAll('button')];
  expect(rows.map(({ textContent }) => textContent)).toEqual(['Summary of chapter 3OpenNote']);
  rows[0]!.click();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'np_1' }));
});
