import type { Translated } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

/** In place of “Add to chat”, while something on the board is selected. */
export const addSelected = text(
  'Add selection to chat',
  'Ajouter la sélection à la discussion',
  'إضافة التحديد إلى المحادثة',
);
export const drawFirst = text(
  'Draw something first.',
  'Dessinez d’abord quelque chose.',
  'ارسم شيئًا أولًا.',
);
export const couldNotAdd = text(
  'Could not add this to the chat.',
  'Impossible de l’ajouter à la discussion.',
  'تعذّرت إضافة هذا إلى المحادثة.',
);
