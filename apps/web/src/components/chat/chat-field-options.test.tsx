// @vitest-environment jsdom
import { expect, it } from 'vite-plus/test';
import { setUpWindow, show } from '../../plugins/testing/window.tsx';
import type { StudyAid } from '../../state/use-study-aids.ts';
import { useChatCommands } from './chat-field-options.ts';

setUpWindow();

it('says beside an aid which plugin it is from, where that is needed', async () => {
  const aid = (skillId: string, from?: string): StudyAid => ({
    skillId,
    label: 'Key terms',
    primitive: 'thread',
    message: 'Make me one.',
    keywords: '',
    ...(from && { from }),
  });
  const all = [aid('practice-drill'), aid('flashcards/terms', 'Decks')];
  function Menu() {
    const commands = useChatCommands({ studyAids: { suggested: all, all }, hasMentions: false });
    const aids = commands.filter(({ group }) => group === 'Ask for');
    return aids.map(({ id, label, hint }) => <p key={id}>{`${label}: ${hint}`}</p>);
  }
  const t = await show([], <Menu />);
  const rows = [...t.host.querySelectorAll('p')].map((row) => row.textContent);
  expect(rows).toEqual(['Key terms: ', 'Key terms: Decks']);
});
