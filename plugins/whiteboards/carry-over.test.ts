import { describe, expect, it } from 'vite-plus/test';
import type { ItemData } from 'fairuz';
import { carryOver, markAsTutors } from './carry-over';

const DRAWING = 'tutor_1';
const el = (id: string, more: object = {}) => ({ id, type: 'rectangle', groupIds: [], ...more });
const byTutor = (id: string, more: object = {}, group = DRAWING) =>
  markAsTutors(el(id, { groupIds: [group], ...more }));
const board = (...elements: object[]): ItemData => ({
  type: 'excalidraw',
  elements,
  appState: { viewBackgroundColor: '#fff' },
  files: {},
});
const elementsOf = (data: ItemData) => data.elements as { id: string }[];
const ids = (data: ItemData) => elementsOf(data).map(({ id }) => id);
const find = (data: ItemData, id: string) => elementsOf(data).find((one) => one.id === id);

describe('taking a drawing of the tutor’s out of a board and putting it back', () => {
  const mine = el('mine');
  const drawn = [byTutor('cell'), byTutor('nucleus')];

  it('leaves what was drawn since, and what was taken out since', () => {
    const before = board(mine, el('old'), ...drawn);
    const now = board({ ...mine, x: 50 }, ...drawn, el('later'));
    const out = carryOver(now, before, board(mine, el('old')));
    expect(ids(out)).toEqual(['mine', 'later']);
    expect(find(out, 'mine')).toMatchObject({ x: 50 });

    const back = carryOver({ ...out, elements: [...elementsOf(out), el('more')] }, out, now);
    expect(ids(back)).toEqual(['mine', 'later', 'more', 'cell', 'nucleus']);
  });

  it('works on a board that was new, and one that is left with nothing', () => {
    const now = board(...drawn, el('later'));
    expect(ids(carryOver(now, board(...drawn), null))).toEqual(['later']);
    expect(ids(carryOver(board(...drawn), board(...drawn), null))).toEqual([]);
    expect(ids(carryOver(board(el('later')), null, now))).toEqual(['later', 'cell', 'nucleus']);
  });

  it('brings back the drawing that it replaced, and not when that was deleted since', () => {
    const older = byTutor('older', {}, 'tutor_0');
    const now = board(...drawn, el('later'));
    const out = carryOver(now, board(...drawn), board(older));
    expect(ids(out)).toEqual(['later', 'older']);
    const deleted = carryOver(now, board(older, ...drawn), board(older));
    expect(ids(deleted)).toEqual(['later']);
  });

  it('takes out what was only moved, and keeps what was written in it', () => {
    const label = byTutor('label', { text: 'Cel', originalText: 'Cel', containerId: 'cell' });
    const kept = byTutor('title', { text: 'A cell', originalText: 'A cell' });
    const before = board(mine, ...drawn, label, kept);
    const now = board(
      mine,
      { ...drawn[0], x: 300 },
      drawn[1]!,
      { ...label, text: 'Cell', originalText: 'Cell' },
      // Only wrapped in another way.
      { ...kept, text: 'A\ncell' },
      el('note', { groupIds: [DRAWING], text: 'mine', containerId: 'nucleus' }),
    );
    const out = carryOver(now, before, board(mine));
    expect(ids(out)).toEqual(['mine', 'label', 'note']);
    // On their own now, and not in a drawing that the tutor can replace.
    for (const id of ['label', 'note']) {
      expect(find(out, id)).toMatchObject({ containerId: null, groupIds: [] });
    }
  });

  it('keeps what a link was put on, and words with one that does not come back', () => {
    const label = byTutor('label', { text: 'Cell', link: null });
    const link = 'https://example.org/';
    const before = board(...drawn, label);
    const linked = board({ ...drawn[0], link }, drawn[1]!, { ...label, link });
    expect(
      ids(carryOver(linked, before, board(byTutor('old', { text: 'Cell' }, 'tutor_0')))),
    ).toEqual(['cell', 'label', 'old']);
    // One that the tutor put there itself goes with the drawing.
    const own = byTutor('own', { link });
    expect(ids(carryOver(board(own, mine), board(own), null))).toEqual(['mine']);
  });

  it('does not keep words twice that also come with what comes back', () => {
    const corrected = { ...byTutor('label', { text: 'Cel' }), text: 'Cell' };
    const older = board(byTutor('old box', {}, 'tutor_0'), {
      ...byTutor('old label', { text: 'Cel' }, 'tutor_0'),
      text: 'Cell',
    });
    const now = board(...drawn, corrected);
    expect(ids(carryOver(board(...drawn, corrected, mine), now, older))).toEqual([
      'mine',
      'old box',
      'old label',
    ]);
  });

  it('keeps one of the same words written twice when they come back once', () => {
    const twice = ['one', 'two'].map((id) => el(id, { text: 'Cell', groupIds: [DRAWING] }));
    const now = board(...drawn, ...twice);
    const older = board(el('theirs', { text: 'Cell', groupIds: ['tutor_0'] }));
    expect(ids(carryOver(now, now, older))).toEqual(['two', 'theirs']);
  });

  it('keeps words that only the tutor says in what comes back', () => {
    const now = board(...drawn, el('theirs', { text: 'Cell', groupIds: [DRAWING] }));
    const older = board(byTutor('old label', { text: 'Cell' }, 'tutor_0'));
    expect(ids(carryOver(now, now, older))).toEqual(['theirs', 'old label']);
  });

  it('does not bring back words that were taken out of the drawing that said them too', () => {
    const [box, theirs] = [byTutor('old box', {}, 'tutor_0'), el('theirs', { text: 'Cell' })];
    const older = board(box, { ...theirs, containerId: 'old box', groupIds: ['tutor_0'] });
    const now = board(...drawn, el('label', { text: 'Cell', groupIds: [DRAWING] }));
    expect(ids(carryOver(board(...elementsOf(now), mine), now, older))).toEqual([
      'mine',
      'old box',
      'theirs',
    ]);
    // They erased the label, or wrote something else in it.
    expect(ids(carryOver(board(...drawn, mine), now, older))).toEqual(['mine', 'old box']);
    const changed = el('label', { text: 'Cells', groupIds: [DRAWING] });
    expect(ids(carryOver(board(...drawn, changed), now, older))).toEqual(['label', 'old box']);
  });

  it('takes a drawing apart of which only something of the learner’s was left', () => {
    const theirs = el('theirs', { groupIds: [DRAWING, 'a group of theirs'] });
    const other = byTutor('other', {}, 'tutor_0');
    // Undone before, so it is on the board with and without the change.
    const out = carryOver(board(theirs, other), board(theirs, other), board(el('theirs')));
    expect(elementsOf(out)).toMatchObject([{ id: 'theirs', groupIds: ['a group of theirs'] }]);
  });

  it('leaves nothing tied to what is gone', () => {
    const arrow = el('arrow', {
      type: 'arrow',
      startBinding: { elementId: 'mine' },
      endBinding: { elementId: 'cell' },
    });
    const tied = { ...mine, boundElements: [{ id: 'arrow' }, { id: 'nucleus' }], frameId: 'cell' };
    const out = carryOver(board(tied, ...drawn, arrow), board(mine, ...drawn), board(mine));
    expect(find(out, 'arrow')).toMatchObject({
      startBinding: { elementId: 'mine' },
      endBinding: null,
    });
    expect(find(out, 'mine')).toMatchObject({ boundElements: [{ id: 'arrow' }], frameId: null });
  });

  it('brings pictures along', () => {
    const picture = { ...board(byTutor('graph')), files: { f1: { id: 'f1' } } };
    expect(carryOver(board(mine), board(), picture)).toMatchObject({ files: { f1: { id: 'f1' } } });
  });
});
