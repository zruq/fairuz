import type { Translated } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

/** Over a recommended book: for someone who learned the subject once, or never did. */
export const forWhom = {
  again: text('If it was a while ago', 'Si cela fait longtemps', 'إن مضى عليه وقت طويل'),
  new: text('If it is new to you', 'Si c’est nouveau pour vous', 'إن كان جديدًا عليك'),
};
/** The button of a subject. */
export const know = text('I know this', 'Je connais', 'أعرف هذا');
/** The same read aloud. */
export const knowThis = text(
  'I know this: {subject}',
  'Je connais : {subject}',
  'أعرف هذا: {subject}',
);
/** Asks the tutor to teach it in the chat. */
export const goOver = text('Go over it with me', 'Regardons ça ensemble', 'لندرسه معًا');
/** Goes to the tutor as the learner’s message. {item} is the name of the list, which leads to it. */
export const pleaseGoOver = text(
  'Go over “{subject}” with me, as I need it for {item}.',
  'Regarde « {subject} » avec moi, juste ce qu’il me faut pour {item}.',
  'لندرس «{subject}» معًا، بقدر ما أحتاج إليه في {item}.',
);
export const plan = text('Make a plan', 'Créer un programme', 'إعداد خطة');
/** Goes to the tutor as the learner’s message. */
export const pleasePlan = text(
  'Make me a plan from {item}.',
  'Fais-moi un programme à partir de {item}.',
  'أعدّ لي خطة انطلاقًا من {item}.',
);
export const start = text('Start reading', 'Commencer à lire', 'بدء القراءة');
/** Opens a book. */
export const open = text('Open', 'Ouvrir', 'فتح');
/** On a small map, opens it over the window. */
export const largerMap = text('Larger map', 'Agrandir la carte', 'تكبير الخريطة');
export const closer = text('Zoom in', 'Zoom avant', 'تكبير');
export const further = text('Zoom out', 'Zoom arrière', 'تصغير');
/** Back to all of it, after they came closer. */
export const wholeMap = text('Whole map', 'Toute la carte', 'الخريطة كاملة');
export const close = text('Close', 'Fermer', 'إغلاق');
export const inMargin = text(
  'A comment in the margin',
  'Un commentaire en marge',
  'تعليق في الهامش',
);
/** In the margin where a chapter begins; the subjects follow. */
export const chapterUses = text(
  'This chapter uses',
  'Ce chapitre s’appuie sur',
  'يعتمد هذا الفصل على',
);
export const nothing = text(
  'There is nothing here yet.',
  'Il n’y a encore rien ici.',
  'لا يوجد شيء هنا بعد.',
);
