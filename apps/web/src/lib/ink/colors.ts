import { INK_ON_PAPER, type InkColor } from '@fairuz/contracts';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';

export const INK_NAMES: Record<InkColor, MessageDescriptor> = {
  black: msg({ message: 'Black', context: 'ink' }),
  brown: msg({ message: 'Brown', context: 'ink' }),
  red: msg({ message: 'Red', context: 'ink' }),
  orange: msg({ message: 'Orange', context: 'ink' }),
  yellow: msg({ message: 'Yellow', context: 'ink' }),
  grey: msg({ message: 'Grey', context: 'ink' }),
  green: msg({ message: 'Green', context: 'ink' }),
  blue: msg({ message: 'Blue', context: 'ink' }),
  violet: msg({ message: 'Violet', context: 'ink' }),
  pink: msg({ message: 'Pink', context: 'ink' }),
};

/** The same inks on dark text: at least 3 to 1 against it. What is black there is light. */
const INK_ON_DARK: Readonly<Record<InkColor, string>> = {
  black: '#e9eff1',
  brown: '#cf9f7d',
  red: '#ff8a82',
  orange: '#ffab66',
  yellow: '#efcb57',
  grey: '#a8a39e',
  green: '#86d48a',
  blue: '#92a8ff',
  violet: '#c3a2ff',
  pink: '#ff9cc4',
};

export const toneOf = (color: InkColor, isDark: boolean): string =>
  (isDark ? INK_ON_DARK : INK_ON_PAPER)[color];

/**
 * Round light ink. Pictures keep their white ground among dark text, and a stroke can go on over
 * one.
 */
export const EDGE_ON_DARK = 'rgb(13 21 24 / 0.55)';
