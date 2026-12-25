// @vitest-environment jsdom
import { type ProjectStart, ProjectSchema } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { NewStarts } from './setup-card.tsx';

afterEach(() => vi.unstubAllGlobals());

const start = (message: string): ProjectStart => ({ message, leadsTo: '15 minutes' });

it('shows what is still there to do of what a reply suggested, and begins with it', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const begun: string[] = [];
  const show = (left: string[]) => {
    const at = '2026-12-27T10:00:00.000Z';
    const project = ProjectSchema.parse({
      id: 'p',
      name: 'Exam',
      purpose: '',
      starts: left.map(start),
      createdAt: at,
      updatedAt: at,
    });
    act(() =>
      root.render(
        <I18nProvider i18n={i18n}>
          <NewStarts
            starts={['One', 'Two'].map(start)}
            project={project}
            disabled={false}
            onStart={({ message }) => begun.push(message)}
          />
        </I18nProvider>,
      ),
    );
  };
  show(['Two', 'Three']);
  const rows = [...host.querySelectorAll('button')];
  expect(rows.map(({ textContent }) => textContent)).toEqual(['Two15 minutes']);
  act(() => rows[0]!.click());
  expect(begun).toEqual(['Two']);
  show(['Three']);
  expect(host.textContent).toBe('');
  act(() => root.unmount());
});
