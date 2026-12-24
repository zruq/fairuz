import type { NoteAddition, NotePage } from '@fairuz/contracts';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
// Activates the default (English) catalog for the notice helpers, which use the Lingui core macro.
import '../../i18n/i18n.ts';
import {
  claimNoteEditor,
  isNoteEditorClaimed,
  onNoteEditorReleased,
} from '../../state/note-insert-bridge.ts';
import {
  buildAdditionCommitPayload,
  forgetUncommittedAdditions,
  formatAdditionNotice,
  hasUncommittedAdditions,
  isNoteSnapshotEmpty,
  noPageYet,
  recordUncommittedAdditions,
  resetNoteAdditionSessionStateForTests,
  saveNoteSnapshot,
} from './use-note-page-session.ts';

function makeAddition(caption: string | null): NoteAddition {
  return {
    id: 'npa_1',
    notePageId: 'np_1',
    projectId: 'p1',
    threadId: null,
    caption,
    markdown: 'Section text',
    place: null,
    swap: null,
    turnId: null,
    messageId: null,
    status: 'pending',
    error: null,
    createdAt: '2026-12-20T00:00:00Z',
    resolvedAt: null,
  };
}

describe('claimNoteEditor single-editor lock', () => {
  it('allows only one active holder per notePageId and releases idempotently', () => {
    const releaseA = claimNoteEditor('np_lock_1');
    expect(releaseA).not.toBeNull();
    expect(isNoteEditorClaimed('np_lock_1')).toBe(true);

    // Second concurrent claim is rejected.
    expect(claimNoteEditor('np_lock_1')).toBeNull();

    // Independent page id can still be claimed.
    const releaseOther = claimNoteEditor('np_lock_2');
    expect(releaseOther).not.toBeNull();

    // Release restores availability; stale release does not evict a new holder.
    releaseA!();
    expect(isNoteEditorClaimed('np_lock_1')).toBe(false);

    const releaseB = claimNoteEditor('np_lock_1');
    expect(releaseB).not.toBeNull();
    releaseA!();
    expect(isNoteEditorClaimed('np_lock_1')).toBe(true);

    releaseB!();
    releaseOther!();
    expect(isNoteEditorClaimed('np_lock_1')).toBe(false);
    expect(isNoteEditorClaimed('np_lock_2')).toBe(false);
  });

  it('tells waiting editors when a claim is released, once, and not on stale releases', () => {
    const released: string[] = [];
    const unsubscribe = onNoteEditorReleased((id) => released.push(id));
    const release = claimNoteEditor('np_lock_3');
    release!();
    release!();
    expect(released).toEqual(['np_lock_3']);
    unsubscribe();
    claimNoteEditor('np_lock_3')!();
    expect(released).toEqual(['np_lock_3']);
  });
});

describe('use-note-page-session pure helpers', () => {
  afterEach(() => {
    resetNoteAdditionSessionStateForTests();
  });

  it('detects empty vs non-empty snapshots accurately', () => {
    expect(
      isNoteSnapshotEmpty({
        content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
        markdown: '',
      }),
    ).toBe(true);
    expect(
      isNoteSnapshotEmpty({
        content: JSON.stringify({
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '   ' }] }],
        }),
        markdown: '   ',
      }),
    ).toBe(true);
    expect(
      isNoteSnapshotEmpty({
        content: JSON.stringify({
          type: 'doc',
          content: [{ type: 'pluginItem', attrs: { itemId: 'pi_1' } }],
        }),
        markdown: '',
      }),
    ).toBe(false);
    expect(
      isNoteSnapshotEmpty({
        content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
        markdown: 'Has markdown',
      }),
    ).toBe(false);
  });

  it('formats addition notices for single, multiple, and failed additions', () => {
    expect(formatAdditionNotice([], 0)).toBeNull();
    expect(formatAdditionNotice([makeAddition('Key lemma')], 0)).toBe('Added “Key lemma”.');
    expect(formatAdditionNotice([makeAddition(null)], 0)).toBe('Added to your note.');
    expect(formatAdditionNotice([makeAddition('A'), makeAddition('B')], 1)).toBe(
      'Added 2 sections to your note. One addition could not be inserted.',
    );
  });

  it('tracks, builds commit payloads for, and forgets uncommitted additions', () => {
    expect(hasUncommittedAdditions('np_1')).toBe(false);
    const swap = { places: [], note: null, was: '', is: '' };
    recordUncommittedAdditions('np_1', [
      { id: 'a1', swap: null, isAtEnd: true },
      { id: 'a2', swap, isAtEnd: false },
      { id: 'a3', error: 'bad md' },
    ]);
    expect(hasUncommittedAdditions('np_1')).toBe(true);

    const built = buildAdditionCommitPayload('np_1', {
      content: '{"type":"doc","content":[]}',
      markdown: 'Body',
      byLearner: true,
    });
    expect(built).toEqual({
      ids: ['a1', 'a2', 'a3'],
      payload: {
        notePageId: 'np_1',
        content: '{"type":"doc","content":[]}',
        markdown: 'Body',
        byLearner: true,
        applied: ['a1', 'a2'],
        failed: [{ id: 'a3', error: 'bad md' }],
        swaps: [{ id: 'a2', swap }],
      },
    });

    forgetUncommittedAdditions('np_1', ['a1', 'a2', 'a3']);
    expect(hasUncommittedAdditions('np_1')).toBe(false);
    expect(
      buildAdditionCommitPayload('np_1', { content: '{}', markdown: '', byLearner: true }),
    ).toBeNull();
  });
});

describe('saveNoteSnapshot', () => {
  const FIRST = { content: '{"first":1}', markdown: 'first', byLearner: true };
  const LATER = { content: '{"later":1}', markdown: 'later', byLearner: true };
  const notePage = { id: 'np_1' } as NotePage;

  /** A server that keeps one page for the highlight, like `ensureNotePageForCrop`. */
  function setup() {
    let stored: typeof FIRST | null = null;
    const ensurePage = vi.fn(async (snapshot: typeof FIRST) => {
      const created = stored === null;
      stored ??= snapshot;
      return { notePage, created };
    });
    const update = vi.fn(async ({ content, markdown, byLearner }: typeof FIRST) => {
      stored = { content, markdown, byLearner };
    });
    const page = noPageYet();
    const save = (snapshot: typeof FIRST, notePageId: string | null = null) =>
      saveNoteSnapshot(snapshot, { notePageId, page, ensurePage, update });
    return { save, ensurePage, update, stored: () => stored };
  }

  it('creates the page once, and saves what was typed meanwhile to it', async () => {
    const { save, ensurePage, stored } = setup();
    await Promise.all([save(FIRST), save(LATER)]);
    expect(ensurePage).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual(LATER);
  });

  it('does not go over a newer save that knew the page already', async () => {
    const { save, stored } = setup();
    const newest = { content: '{"newest":1}', markdown: 'newest', byLearner: true };
    await Promise.all([save(FIRST), save(LATER), save(newest, notePage.id)]);
    expect(stored()).toEqual(newest);
  });

  it('makes no page for nothing, but takes the words out that were in it', async () => {
    const { save, ensurePage, stored } = setup();
    const nothing = { content: '{"type":"doc","content":[]}', markdown: '', byLearner: true };
    await save(nothing);
    expect(ensurePage).not.toHaveBeenCalled();
    await Promise.all([save(FIRST), save(nothing)]);
    expect(stored()).toEqual(nothing);
  });

  it('saves to the page a server had stored before it stopped without saying so', async () => {
    const { save, ensurePage, update, stored } = setup();
    ensurePage.mockImplementationOnce(async (snapshot) => {
      await update(snapshot);
      throw new Error('closed');
    });
    await expect(save(FIRST)).rejects.toThrow('closed');
    await save(LATER);
    expect(stored()).toEqual(LATER);
  });
});
