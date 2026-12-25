// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { lineAt, placeOf } from './chat-lines.ts';

const chat = document.createElement('div');
const write = (html: string) => (chat.innerHTML = html);
const reply = (holder: string, lines: readonly string[], steps: readonly string[] = []) =>
  `<div ${holder}><article class="tutor-reply">
    ${steps.length > 0 ? `<ul>${steps.map((step) => `<li>${step}</li>`).join('')}</ul>` : ''}
    <div class="fairuz-prose">${lines.map((line) => `<p>${line}</p>`).join('')}</div>
  </article></div>`;
const asked = (id: string, words: string) =>
  `<div data-message-id="${id}"><div data-said><p>${words}</p></div></div>`;
const at = (words: string) =>
  [...chat.querySelectorAll('p, li')].find((line) => line.textContent === words)!;
const now = (place: ReturnType<typeof placeOf>) => lineAt(chat, place)?.textContent ?? null;

beforeEach(() => {
  Object.assign(globalThis, { CSS: { escape: (text: string) => text } });
});

describe('a place in a chat', () => {
  it('stays in a reply that is saved, whatever comes after it and shows of its steps', () => {
    write(asked('m1', 'Why?') + reply('data-turn="t1"', ['One', 'Two', 'Three'], ['Read', 'Drew']));
    const place = placeOf(chat, at('Two'), 40);
    write(
      asked('m1', 'Why?') +
        reply('data-message-id="m2" data-turn="t1"', ['One', 'Two', 'Three']) +
        asked('m3', 'And then?') +
        reply('data-message-id="m4" data-turn="t2"', ['Short.']),
    );
    expect(now(place)).toBe('Two');
  });

  it('is the last line where a message has fewer now, or else the message', () => {
    write(asked('m1', 'Why?') + reply('data-message-id="m2" data-turn="t1"', ['One', 'Two']));
    const place = placeOf(chat, at('Two'), 0);
    write(asked('m1', 'Why?') + reply('data-message-id="m2" data-turn="t1"', ['One']));
    expect(now(place)).toBe('One');

    const said = placeOf(chat, chat.querySelector('[data-said]')!, 24);
    write('<div data-message-id="m1"><textarea></textarea></div>');
    expect(lineAt(chat, said)).toBe(chat.querySelector('[data-message-id="m1"]'));
  });

  it('is nowhere once its message is gone', () => {
    write(asked('m1', 'Why?') + reply('data-message-id="m2" data-turn="t1"', ['One']));
    const place = placeOf(chat, at('One'), 0);
    write(asked('m1', 'Why?') + reply('data-turn="t2"', ['Anew']));
    expect(lineAt(chat, place)).toBeNull();
  });

  it('can be over the first message', () => {
    write(`<div class="fairuz-prose"><p>What this chat is about</p></div>${asked('m1', 'Why?')}`);
    const place = placeOf(chat, at('What this chat is about'), 12);
    expect(place.within).toBeNull();
    expect(now(place)).toBe('What this chat is about');
  });
});
