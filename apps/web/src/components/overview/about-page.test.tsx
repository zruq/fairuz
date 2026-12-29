// @vitest-environment jsdom
// Before the window, which brings the server.
import { openWindow } from '../../testing/whole-window.tsx';
import type { ThreadMessage } from '@fairuz/contracts';
import { beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { setUp } from '../../../../server/src/testing/plan-work.ts';
import { projectNote } from '../../state/project-notes.ts';
import { ProjectPage } from './project-page.tsx';

/** What the learner tells the tutor about a project, in a window on the server itself. */

// The notes load their editor when they are first shown, which can take longer than a test may.
beforeAll(() => import('../rich-field/rich-field-editor.tsx'), 60_000);
beforeEach(() => {
  // The editor asks where its words are.
  const nowhere = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) as DOMRect;
  Range.prototype.getBoundingClientRect = nowhere;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
});

const WISH = 'Tell me where words come from.';

async function open(texts: { purpose?: string; tutorNote?: string }) {
  const { server, project, script, requests } = await setUp();
  const { db } = server;
  db.updateProject(project.id, texts);
  const t = await openWindow(server, {
    projectId: project.id,
    tabs: [{ kind: 'page', id: 'about' }],
    page: <ProjectPage page="about" />,
  });
  const fields = () => [...t.host.querySelectorAll<HTMLElement>('[contenteditable]')];
  await vi.waitFor(async () => {
    await t.settle();
    expect(fields()).toHaveLength(2);
  }, 5000);
  return {
    ...t,
    script,
    requests,
    purpose: projectNote(project, 'purpose'),
    tutorNote: projectNote(project, 'tutorNote'),
    saved: () => {
      const { purpose, tutorNote } = db.getProject(project.id)!;
      return { purpose, tutorNote };
    },
    /** As the tutor or another window does. */
    change: (changes: { purpose?: string; tutorNote?: string }) =>
      t.client.updateProject(project.id, changes),
    messages: (threadId: string): ThreadMessage[] => db.listMessages(threadId),
  };
}

it('has the tutor go through what was just typed, in a chat beside the page', async () => {
  const t = await open({ purpose: 'French for Lyon.', tutorNote: `In French. ${WISH}` });
  t.purpose.write('French for Lyon, by June.');
  const line = `${WISH.slice(0, -1)} when I ask.`;
  t.script.push({
    calls: [
      ['update_purpose', { purpose: 'French for Lyon, by June.\nI can read, but not speak.' }],
      ['suggest_to_remember', { line, where: 'project', replaces: WISH }],
    ],
  });
  await t.press('Talk it through with Fairuz');

  const [request] = t.requests;
  expect(request!.prompt).toContain('Can we go through what I wrote about this project?');
  expect(request!.prompt).toContain('The learner has two texts about this project');
  expect(request!.systemPrompt).toContain('French for Lyon, by June.');
  const { inUse, chat } = t.screen();
  expect(inUse).toBe('page:about');
  expect(chat).not.toBeNull();

  // What it is for changes with the reply, and how to work here with their click.
  const purpose = 'French for Lyon, by June.\n\nI can read, but not speak.';
  expect(t.saved()).toEqual({ purpose, tutorNote: `In French. ${WISH}` });
  const reply = t.messages(chat!).at(-1)!;
  await t.client.remember(chat!, reply.id, 'project');
  await t.quiet();
  expect(t.saved().tutorNote).toBe(`In French. ${line}`);
  expect(t.host.textContent).toContain('I can read, but not speak.');
  expect(t.host.textContent).toContain(line);
});

it('asks for help with words of its own while nothing is written', async () => {
  const t = await open({});
  await t.press('Talk it through with Fairuz');
  expect(t.requests[0]!.prompt).toContain('Help me write what this project is for');
});

it('shows both versions when it was changed elsewhere while they wrote', async () => {
  const t = await open({ purpose: 'The test is on 14 January.' });
  t.purpose.write('The test is on 14 January. Mostly verbs.');
  await t.change({ purpose: 'The test is on 20 January.' });
  // Counted in turns and not in time: on a busy computer a turn takes longer.
  const isSaid = () => t.host.textContent.includes('This was also changed somewhere else');
  for (let i = 0; i < 100 && !isSaid(); i++) await t.settle();
  expect(isSaid()).toBe(true);
  expect(t.host.textContent).toContain('The test is on 20 January.');
  // Nothing goes to a tutor that would read the other one.
  await t.press('Talk it through with Fairuz');
  expect(t.requests).toHaveLength(0);
  expect(t.saved().purpose).toBe('The test is on 20 January.');
  await t.press('Keep mine');
  expect(t.saved().purpose).toBe('The test is on 14 January. Mostly verbs.');
  expect(t.host.textContent).not.toContain('This was also changed somewhere else');
});
