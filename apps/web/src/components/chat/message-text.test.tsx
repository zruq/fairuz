// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import { fragmentToQuoteText } from '../../lib/side-chat.ts';
import { deckItem, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { MessageText } from './message-text.tsx';
import { ChatItemsProvider, NOTHING_SENT } from './tokens/chat-items.tsx';

setUpWindow();

const { id } = deckItem();
const TEXT = `Go over [the *cards* on $x^2$](fairuz-ref:plugin_item/${id}) and [an old one](fairuz-ref:plugin_item/gone).`;

async function message(isOwn: boolean) {
  const opened = vi.fn();
  const mentioned = vi.fn();
  const t = await show(
    [deckItem()],
    <ChatItemsProvider projectId="p" crops={[]} onOpen={opened}>
      <MessageText
        content={TEXT}
        sent={isOwn ? NOTHING_SENT : undefined}
        onOpenMention={mentioned}
      />
    </ChatItemsProvider>,
  );
  await settle();
  return { host: t.host, opened, mentioned };
}

it('names an item of the project as a link in what the tutor writes', async () => {
  const { host, opened, mentioned } = await message(false);
  const links = host.querySelectorAll<HTMLElement>('[role="link"]');
  // The one that is gone is only words.
  expect(links).toHaveLength(1);
  expect(host.querySelector('.fairuz-token')).toBeNull();
  expect(links[0]!.querySelector('em')?.textContent).toBe('cards');
  expect(links[0]!.querySelector('.katex')).not.toBeNull();
  expect(host.textContent).toMatch(/ and an old one\.\s*$/);

  await settle(() => links[0]!.querySelector('em')!.click());
  expect(opened).toHaveBeenCalledExactlyOnceWith({ kind: 'plugin_item', id }, null);
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  await settle(() => void links[0]!.dispatchEvent(enter));
  expect(opened).toHaveBeenCalledTimes(2);
  expect(mentioned).not.toHaveBeenCalled();
});

it('keeps the name of an item when the reply is quoted or copied', async () => {
  const { host } = await message(false);
  expect(fragmentToQuoteText(host)).toContain(
    `[the cards on $x^2$](fairuz-ref:plugin_item/${id}) and [an old one]`,
  );
  expect(fragmentToQuoteText(host, { plain: true })).toBe(
    'Go over the cards on $x^2$ and an old one.',
  );
});

it('shows it as a token in a message of the learner', async () => {
  const { host, opened } = await message(true);
  expect(host.querySelector('[role="link"]')).toBeNull();
  await settle(() => host.querySelector<HTMLElement>('button .fairuz-token')!.click());
  expect(opened).toHaveBeenCalledExactlyOnceWith({ kind: 'plugin_item', id }, null);
});
