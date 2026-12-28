import type { Translated, TranslatedCount } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

export const today = text('Today', 'Aujourd’hui', 'اليوم');
export const tomorrow = text('Tomorrow', 'Demain', 'غدًا');

// How the calendar is shown, and going through it.
export const view = text('View', 'Affichage', 'العرض');
export const week = text('Week', 'Semaine', 'أسبوع');
export const month = text('Month', 'Mois', 'شهر');
export const agenda = text('Agenda', 'Liste', 'القائمة');
export const previousMonth = text('Previous month', 'Mois précédent', 'الشهر السابق');
export const nextMonth = text('Next month', 'Mois suivant', 'الشهر التالي');
export const previousWeek = text('Previous week', 'Semaine précédente', 'الأسبوع السابق');
export const nextWeek = text('Next week', 'Semaine suivante', 'الأسبوع التالي');
export const openWeek = text('Open week', 'Ouvrir la semaine', 'فتح الأسبوع');
/** The name of a button, then its key. */
export const withKey = text('{name} ({key})', '{name} ({key})', '{name} ({key})');

export const monthsAndProjects = text('Months and projects', 'Mois et projets', 'الأشهر والمواد');
export const projects = text('Projects', 'Projets', 'المواد');
export const allProjects = text('All projects', 'Tous les projets', 'كل المواد');
export const nothingYet = text(
  'Nothing planned yet',
  'Rien de prévu pour l’instant',
  'لا شيء في التقويم بعد',
);
export const whatIsHere = text(
  'What you plan in your projects is here.',
  'Ce que vous prévoyez dans vos projets se trouve ici.',
  'هنا ما تخطط له في موادك.',
);
export const open = text('Open', 'Ouvrir', 'فتح');
/** The plugin that it is from could not say what is on which day. */
export const stopped = text('Could not be read', 'Lecture impossible', 'تعذرت قراءته');
/** Something in the calendar. */
export const hide = text('Hide', 'Masquer', 'إخفاء');
export const show = text('Show', 'Afficher', 'إظهار');

// Deadlines, such as exams.
/** “Exam: Algebra” */
export const deadlineOf = text('{title}: {name}', '{title} : {name}', '{title}: {name}');
export const deadlineOn = text(
  '{title}: {name}, {day}',
  '{title} : {name}, {day}',
  '{title}: {name}، {day}',
);
export const isOver = text('Over', 'Passé', 'انتهى');
export const daysLeft: TranslatedCount = {
  en: { one: '{count} day', other: '{count} days' },
  fr: { one: '{count} jour', other: '{count} jours' },
  ar: {
    zero: '{count} يوم',
    one: 'يوم واحد',
    two: 'يومان',
    few: '{count} أيام',
    many: '{count} يومًا',
    other: '{count} يوم',
  },
};

// Work.
/** A thing to do. */
export const done = text('Done', 'Fait', 'تم');
/** A whole day. */
export const dayDone = text('Done', 'Terminé', 'تم');
export const doneTitle = text('Done: {title}', 'Fait : {title}', 'تم: {title}');
export const allDone = text('All done', 'Tout est fait', 'أنهيتَ كل شيء');
export const nothingPlanned = text('Nothing planned.', 'Rien de prévu.', 'لا شيء لهذا اليوم.');
export const moveTo = text('Move to', 'Déplacer vers', 'نقل إلى');
export const moveItem = text('Move {title}', 'Déplacer « {title} »', 'نقل {title}');
/** Things on a day there is no room to list. */
export const more = text('{count} more', '{count} de plus', '{count} أخرى');
export const toGo = text('{duration} to go', 'Encore {duration}', 'بقي {duration}');
export const left = text('{duration} left', 'Encore {duration}', 'بقي {duration}');
export const noRoomFor = text(
  'No room for {topics} ({duration})',
  'Pas de place pour {topics} ({duration})',
  'لا وقت لـ{topics} ({duration})',
);
export const noRoomForWork = text(
  'No room for {duration} of work',
  'Pas de place pour {duration} de travail',
  'لا وقت لـ{duration} من العمل',
);

// The room on a day.
/** Without study, because the learner wants it so. */
export const keptFree = text('Kept free', 'Jour libre', 'يوم فارغ');
/** A weekday that the plan does not use. */
export const dayOff = text('Day off', 'Jour de repos', 'يوم راحة');
export const fits = text('Fits', 'Ça tient', 'الوقت يكفي');
export const full = text('Full', 'Complet', 'ممتلئ');
export const over = text('{duration} over', '{duration} en trop', '{duration} زيادة');
export const room = text('{duration} free', '{duration} de libre', 'متاح: {duration}');
export const keepFree = text('Keep free', 'Garder libre', 'تركه فارغًا');
export const keepThisDayFree = text(
  'Keep this day free',
  'Garder ce jour libre',
  'ترك هذا اليوم فارغًا',
);
export const useThisDay = text('Use this day', 'Utiliser ce jour', 'الدراسة في هذا اليوم');
