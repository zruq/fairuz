// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { layNothingOut, settle } from '../../plugins/testing/window.tsx';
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

it('leaves the keys on a picture in the message box to its caption and its button', async () => {
  const onSubmit = vi.fn();
  const written: string[] = [];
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
          value={'Look:\n\n![image](fairuz-drawing:d1)\n\nMore'}
          onChange={(next) => written.push(next)}
          onSubmit={onSubmit}
          submitOnEnter
        />
      </I18nProvider>,
    ),
  );
  for (const on of ['figure input', 'figure button']) {
    const control = host.querySelector<HTMLElement>(on)!;
    control.focus();
    for (const key of ['c', 'Enter']) {
      act(() => {
        control.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      });
    }
  }
  expect(onSubmit).not.toHaveBeenCalled();
  expect(written).toEqual([]);
});
