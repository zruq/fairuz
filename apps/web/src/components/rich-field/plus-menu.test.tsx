// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { layNothingOut, settle } from '../../plugins/testing/window.tsx';
import type { BlockCommand } from '../notes/note-blocks.ts';
import { PenIcon } from '../ui/icons.tsx';
import RichFieldEditor from './rich-field-editor.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  layNothingOut();
});
afterEach(async () => {
  close();
  // Tiptap takes an editor down a moment after React.
  await new Promise((done) => setTimeout(done, 5));
  vi.unstubAllGlobals();
});

/** A message box, where Enter sends. */
async function open() {
  const picked: string[] = [];
  const written: string[] = [];
  const onSubmit = vi.fn();
  const onCancel = vi.fn();
  const command = (id: string, label: string): BlockCommand => ({
    id,
    label,
    hint: '',
    group: 'Ask for',
    keywords: '',
    icon: PenIcon,
    run: () => picked.push(id),
  });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  await settle(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <RichFieldEditor
          value="Help me"
          onChange={(next) => written.push(next)}
          onSubmit={onSubmit}
          onCancel={onCancel}
          submitOnEnter
          toolbar="bottom"
          formatting={false}
          menuButton="Add"
          slashCommands={[command('quiz', 'Quiz'), command('plan', 'Study plan')]}
          slashGroups={['Ask for']}
        />
      </I18nProvider>,
    ),
  );
  // In jsdom only this makes it something that can have the focus.
  host.querySelector<HTMLElement>('.ProseMirror')!.tabIndex = 0;
  const plus = host.querySelector<HTMLElement>('[title="Add"]')!;
  const field = () => document.querySelector<HTMLInputElement>('[data-note-popover] input');
  const rows = () =>
    [...document.querySelectorAll('[role="option"]')].map(({ textContent }) => textContent);
  const type = (text: string) =>
    settle(() => {
      // Past React, which would not hear of it else.
      Reflect.set(HTMLInputElement.prototype, 'value', text, field());
      field()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const key = (name: string) =>
    settle(() => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
    });
  return { host, plus, field, rows, type, key, picked, written, onSubmit, onCancel };
}

it('looks for what is typed after a press on the +, and writes none of it into the text', async () => {
  const t = await open();
  await settle(() => t.plus.click());
  expect(document.activeElement).toBe(t.field());
  expect(t.rows()).toEqual(['Quiz', 'Study plan']);
  await t.type('pla');
  expect(t.rows()).toEqual(['Study plan']);
  await t.key('Enter');
  expect(t.picked).toEqual(['plan']);
  expect(t.field()).toBeNull();
  expect(t.written).toEqual([]);
  // Enter was for the menu.
  expect(t.onSubmit).not.toHaveBeenCalled();
});

it('stays open when there is no such thing, and Escape goes back to the text', async () => {
  const t = await open();
  await settle(() => t.plus.click());
  await t.type('zzz');
  expect(document.querySelector('[data-note-popover]')!.textContent).toBe('No results');
  await t.key('Enter');
  expect(t.field()).not.toBeNull();
  await t.key('Escape');
  expect(t.field()).toBeNull();
  await vi.waitFor(() => expect(document.activeElement?.className).toContain('ProseMirror'));
  expect([t.picked, t.written]).toEqual([[], []]);
  // Nor did either key reach what is around the field.
  expect(t.onSubmit).not.toHaveBeenCalled();
  expect(t.onCancel).not.toHaveBeenCalled();
});

it('closes with a second press', async () => {
  const t = await open();
  await settle(() => t.plus.click());
  await settle(() => t.plus.click());
  expect(document.querySelector('[data-note-popover]')).toBeNull();
});
