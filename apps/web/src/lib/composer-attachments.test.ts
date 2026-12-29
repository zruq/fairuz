import { describe, expect, it } from 'vite-plus/test';
import {
  attachmentKey,
  attachmentsToPlace,
  removedAfterEdit,
  type WaitingAttachment,
  withAllAttachments,
  withSuggestion,
  hasItems,
  isNamedIn,
  isOnePassage,
  itemAlone,
} from './composer-attachments.ts';

const passage: WaitingAttachment = { ref: { kind: 'capture', id: 'crop_1' }, label: 'p. 4' };
const image: WaitingAttachment = { ref: { kind: 'drawing', id: 'drw_1' }, label: 'Image' };
const question1: WaitingAttachment = {
  ref: { kind: 'quiz', id: 'art_1', itemId: 'q1' },
  label: 'What is a group?',
};
const question2: WaitingAttachment = {
  ref: { kind: 'quiz', id: 'art_1', itemId: 'q2' },
  label: 'What is a ring?',
};
const QUESTION_1 = '[What is a group?](fairuz-attachment:quiz/art_1#item=q1)';
const QUESTION_2 = '[What is a ring?](fairuz-attachment:quiz/art_1#item=q2)';
const PASSAGE = '[p. 4](fairuz-attachment:capture/crop_1)';
const IMAGE = '[Image](fairuz-attachment:drawing/drw_1)';

describe('composer attachments', () => {
  it('leaves a quote in the text, which is nowhere else', () => {
    const quote = '[“So”](fairuz-attachment:quote/msg_1#text=So%20it%20is.)';
    // A suggestion that fills a box with nothing but a quote in it goes after the quote.
    expect(withSuggestion('Why?', `${quote} `, [], '')).toBe(`${quote} Why?`);
    expect(attachmentKey({ kind: 'quote', id: 'msg_1', text: 'a' })).not.toBe(
      attachmentKey({ kind: 'quote', id: 'msg_1', text: 'b' }),
    );
  });

  it('places what is not in the text, unless it was taken out or is on its way', () => {
    expect(attachmentsToPlace([passage, image], `Why ${PASSAGE}?`, new Set())).toEqual([image]);
    expect(attachmentsToPlace([passage, image], '', new Set(['capture/crop_1']))).toEqual([image]);
  });

  it('remembers what is taken out, and forgets it when it comes back', () => {
    const removed = removedAfterEdit([], `Why ${PASSAGE}?`, 'Why ?');
    expect(removed).toEqual(['capture/crop_1']);
    expect(removedAfterEdit(removed, 'Why ?', `Why ${PASSAGE}?`)).toEqual([]);
    // Nothing about attachments changed: the same list, so nothing renders again.
    expect(removedAfterEdit(removed, 'Why ?', 'Why not?')).toBe(removed);
  });

  it('keeps what is attached when a suggestion takes the place of the text', () => {
    // Nothing but attachments, or a suggestion left as it was.
    for (const text of [PASSAGE, `${PASSAGE} Give an example`]) {
      expect(withSuggestion('Explain it', text, [passage, image], 'Give an example')).toBe(
        `${PASSAGE} Explain it`,
      );
    }
  });

  it('never replaces what the learner wrote', () => {
    const text = `So ${PASSAGE} is`;
    expect(withSuggestion('Explain it', text, [passage], '')).toBe(`${text}\n\nExplain it`);
    expect(withSuggestion('', text, [passage], '')).toBe(text);
  });

  it('takes two questions of one quiz for two attachments', () => {
    expect(attachmentKey(question1.ref)).not.toBe(attachmentKey(question2.ref));
    expect(attachmentsToPlace([question2], `Is ${QUESTION_1} harder?`, new Set())).toEqual([
      question2,
    ]);
    // A link of an older message does not say which question: it is the one the message is about.
    const old = 'Why [this](fairuz-attachment:quiz/art_1)?';
    expect(withAllAttachments(old, [question2])).toBe(old);
    expect(withAllAttachments(`Why ${QUESTION_1}?`, [question2])).toContain(QUESTION_2);
  });

  it('knows the one thing that a message is about before there are words', () => {
    const NOTE = '[Lagrange](fairuz-ref:note/n1)';
    const RESULT = '[Quiz](fairuz-attachment:quiz/art_1)';
    expect(itemAlone(`${NOTE} `)).toBe('note:n1');
    expect(itemAlone(RESULT)).toBe('artifact:art_1');
    // A part of something is no whole thing, and of two nobody knows which.
    for (const text of ['', PASSAGE, QUESTION_1, `${NOTE} ${RESULT}`, `${NOTE} and`]) {
      expect(itemAlone(text)).toBeNull();
    }
    const texts = [PASSAGE, `${PASSAGE} ${IMAGE}`, `${PASSAGE} ${NOTE}`, `Why ${PASSAGE}?`, IMAGE];
    expect(texts.map(isOnePassage)).toEqual([true, false, false, false, false]);
    expect([NOTE, PASSAGE, 'Why?'].map(hasItems)).toEqual([true, true, false]);
    expect(isNamedIn(`Why ${NOTE}?`, { kind: 'note', id: 'n1' })).toBe(true);
    expect(isNamedIn(`Why ${NOTE}?`, { kind: 'pdf', id: 'n1' })).toBe(false);
    expect(isNamedIn(PASSAGE, passage.ref)).toBe(true);
  });

  it('puts the attachments of an older message in front of its text', () => {
    expect(withAllAttachments('Why?', [passage, image])).toBe(`${PASSAGE} ${IMAGE}\n\nWhy?`);
    expect(withAllAttachments(`Why ${PASSAGE}?`, [passage])).toBe(`Why ${PASSAGE}?`);
    expect(withAllAttachments('', [image])).toBe(IMAGE);
  });
});
