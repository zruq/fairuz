import type { Translated } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

export const sendWhiteboard = text(
  'Send whiteboard to chat',
  'Envoyer le tableau blanc dans la discussion',
  'إرسال السبّورة إلى المحادثة',
);
export const sendSelection = text(
  'Send selection to chat',
  'Envoyer la sélection dans la discussion',
  'إرسال التحديد إلى المحادثة',
);
export const sending = text('Sending…', 'Envoi…', 'جارٍ الإرسال…');
export const attachImage = text(
  'Attach an image to your next chat message',
  'Joindre une image à votre prochain message',
  'إرفاق صورة برسالتك التالية في المحادثة',
);
export const attached = text(
  'Attached to chat.',
  'Joint à la discussion.',
  'أُرفقت اللقطة بالمحادثة.',
);
export const drawFirst = text(
  'Draw something first.',
  'Dessinez d’abord quelque chose.',
  'ارسم شيئًا أولًا.',
);
export const couldNotSend = text(
  'Could not send this to the chat.',
  'Impossible d’envoyer ceci dans la discussion.',
  'تعذّر إرسال هذا إلى المحادثة.',
);
