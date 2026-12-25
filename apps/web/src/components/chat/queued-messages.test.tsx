// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import { setUpWindow, show } from '../../plugins/testing/window.tsx';
import type { QueuedMessage } from '../../state/workbench-store.ts';
import { QueuedMessages } from './queued-messages.tsx';

setUpWindow();

const waiting = (id: string, content: string): QueuedMessage => ({
  id,
  content,
  drawings: [],
  quiz: null,
  reports: [],
  sendNow: false,
  activeView: null,
});
const buttons = (name: string) =>
  [...document.querySelectorAll('button')].filter(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );

it('offers to send the next message now, and to edit or remove any', async () => {
  const on = { onSendNow: vi.fn(), onEdit: vi.fn(), onRemove: vi.fn() };
  const messages = [
    waiting('a', 'Why [p. 7](fairuz-attachment:capture/crop_in)?'),
    waiting('b', 'And then?'),
  ];
  await show([], <QueuedMessages messages={messages} paused={false} {...on} />);

  expect(document.body.textContent).toContain('Why p. 7?');
  expect(document.body.textContent).toContain('Sends after this reply');
  expect(buttons('Send now')).toHaveLength(1);
  buttons('Send now')[0]!.click();
  expect(on.onSendNow).toHaveBeenCalledWith('a');
  buttons('Edit in the composer')[1]!.click();
  expect(on.onEdit).toHaveBeenCalledWith('b');
  buttons('Remove')[1]!.click();
  expect(on.onRemove).toHaveBeenCalledWith('b');
});

it('shows a result as what Fairuz says, with nothing of the learner’s to edit', async () => {
  const on = { onSendNow: vi.fn(), onEdit: vi.fn(), onRemove: vi.fn() };
  const quiz = { ref: { artifactId: 'art', runId: 'run' }, label: 'Newton' };
  await show([], <QueuedMessages messages={[{ ...waiting('a', ''), quiz }]} paused {...on} />);
  expect(document.querySelector('.chat-news')!.textContent).toContain('Finished');
  expect(document.querySelector('.chat-asked')).toBeNull();
  expect(buttons('Edit in the composer')).toEqual([]);
  expect(buttons('Remove')).toHaveLength(1);
});

it('does not promise to send by itself while it is paused', async () => {
  const on = { onSendNow: vi.fn(), onEdit: vi.fn(), onRemove: vi.fn() };
  await show([], <QueuedMessages messages={[waiting('a', 'Why?')]} paused {...on} />);
  expect(document.body.textContent).toContain('Waiting');
  expect(document.body.textContent).not.toContain('Sends after this reply');
});

it('does not promise it for a message from before a restart, which waits after the reply too', async () => {
  const on = { onSendNow: vi.fn(), onEdit: vi.fn(), onRemove: vi.fn() };
  const held = { ...waiting('a', 'Why?'), held: true };
  await show([], <QueuedMessages messages={[held]} paused={false} {...on} />);
  expect(document.body.textContent).toContain('Waiting');
  expect(buttons('Send now')[0]!.title).toBe('Stop reply and send now');
});
