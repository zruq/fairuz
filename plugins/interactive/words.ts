import type { Translated } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

export const silent = text('It stopped responding.', 'Elle ne répond plus.', 'لم يعد يستجيب.');
export const flood = text(
  'It sent messages without end.',
  'Elle envoyait des messages sans fin.',
  'كان يرسل رسائل بلا توقف.',
);
export const keyboard = text(
  'It kept taking the keyboard.',
  'Elle bloquait sans cesse le clavier.',
  'كان يستولي على لوحة المفاتيح باستمرار.',
);
export const left = text(
  'It tried to go to another address.',
  'Elle a essayé d’aller à une autre adresse.',
  'حاول الانتقال إلى عنوان آخر.',
);
export const nothingYet = text(
  'There is nothing here yet.',
  'Il n’y a encore rien ici.',
  'لا يوجد شيء هنا بعد.',
);
export const cannotOpen = text(
  'Could not open this.',
  'Impossible d’ouvrir cet élément.',
  'تعذّر فتح هذا العنصر.',
);
export const opening = text('Opening…', 'Ouverture…', 'جارٍ الفتح…');
export const wentWrong = text(
  'Something went wrong here.',
  'Un problème est survenu ici.',
  'حدث خطأ هنا.',
);
export const closed = text(
  'This stopped working, so it was closed.',
  'Elle a cessé de fonctionner et a été fermée.',
  'توقّف عن العمل فأُغلق.',
);
export const startAgain = text('Start again', 'Recommencer', 'البدء من جديد');
export const forget = text(
  'Start again and forget what I did',
  'Recommencer et effacer ce que vous avez fait',
  'البدء من جديد ونسيان ما فعلته',
);
/** The same word as above the results of a quiz. */
export const discuss = text('Discuss', 'En discuter', 'ناقش');
/** In place of Discuss, when Fairuz planned what comes after it. */
export const done = text('Done', 'J’ai fini', 'انتهيت');
/** Goes to the tutor as the learner’s message, with what they tried. */
export const letsDiscuss = text(
  'Let’s talk about “{title}”.',
  'Parlons de « {title} ».',
  'لنتحدّث عن «{title}».',
);
export const askToFix = text(
  'Ask Fairuz to fix it',
  'Demander à Fairuz de corriger',
  'اطلب من فيروز إصلاحه',
);
/** Goes to the tutor as the learner’s message. `title` is the name of the activity. */
export const pleaseFix = text(
  'Something doesn’t work in “{title}”. Please fix it.',
  'Quelque chose ne marche pas dans « {title} ». Corrige-le, s’il te plaît.',
  'هناك شيء لا يعمل في «{title}». أصلحه من فضلك.',
);
/** Goes to the tutor with a message. `problem` is an error, mostly in English. */
export const problem = text(
  'Something is wrong in it: {problem}',
  'Il y a un problème dedans : {problem}',
  'فيه مشكلة: {problem}',
);
/** For screen readers: the area that the page is shown in. */
export const frame = text('Activity: {title}', 'Activité : {title}', 'نشاط: {title}');
