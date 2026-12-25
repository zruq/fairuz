// @vitest-environment jsdom
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { useNewProject } from '../../state/new-project.ts';
import { endReaction, showReaction } from '../../state/reactions.ts';
import { Ring } from './ring.tsx';

let close = () => {};
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

/** The large mark right after the tutor reacted, and what was moved out of the way. */
function react(isStill: boolean) {
  const animate = vi.fn(() => ({ cancel: () => {} }));
  Element.prototype.animate = animate as unknown as Element['animate'];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: isStill }));
  i18n.loadAndActivate({ locale: 'en', messages: {} });
  useNewProject.setState({ threadId: 'c1', opening: false });

  const box = document.createElement('div');
  const root = createRoot(box);
  const ring = createElement(Ring, { mode: 'waiting', dragging: false, onChoose: () => {} });
  act(() => root.render(createElement(I18nProvider, { i18n }, ring)));
  close = () => act(() => root.unmount());
  act(() => showReaction('c1', 't1', 'hello'));
  const isPlaying = box.querySelector('[data-playing]') !== null;
  act(() => endReaction('c1', 't1'));
  return {
    isPlaying,
    moves: animate.mock.calls.length,
    isOver: !box.querySelector('.reacting-mark'),
  };
}

it('brings the nuqta home before it reacts, and back', () => {
  const { isPlaying, moves, isOver } = react(false);
  expect(isPlaying).toBe(false);
  expect(moves).toBeGreaterThan(0);
  expect(isOver).toBe(true);
});

it('moves nothing under reduced motion: the still is there at once', () => {
  expect(react(true)).toEqual({ isPlaying: true, moves: 0, isOver: true });
});
