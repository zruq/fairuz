/**
 * The drawing of the mark. `FairuzMark` in the app says what it means.
 */
export type Cut = 'text' | 'display';

export const MARK_CUTS: Record<Cut, { arc: string; nuqta: string }> = {
  // Nuqta: a square of side 7.4 leaning 32°, around 11.8,17.15.
  text: {
    arc: 'M23 12.75C23 13.02 22.99 13.29 22.97 13.55H19.36C18.96 9.51 15.55 6.35 11.4 6.35C7.25 6.35 3.84 9.51 3.44 13.55H1.03C1.01 13.29 1 13.02 1 12.75C1 6.68 5.92 1.75 12 1.75C18.08 1.75 23 6.68 23 12.75Z',
    nuqta: '10.62,12.05 16.9,15.97 12.98,22.25 6.7,18.33',
  },
  // Nuqta of side 6.6, around 11.8,17.08.
  display: {
    arc: 'M23 13.38C23 13.58 22.99 13.78 22.98 13.98H19.63C19.09 9.8 15.52 6.58 11.2 6.58C6.88 6.58 3.31 9.8 2.77 13.98H1.02C1.01 13.78 1 13.58 1 13.38C1 7.3 5.92 2.38 12 2.38C18.08 2.38 23 7.3 23 13.38Z',
    nuqta: '10.75,12.53 16.35,16.03 12.85,21.62 7.25,18.13',
  },
};
