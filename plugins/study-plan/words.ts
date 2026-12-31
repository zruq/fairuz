import type { Translated, TranslatedCount } from 'fairuz';
import type { PlanItemKind, PlanStepKind, PlanTopicState } from './plan';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

export const today = text('Today', 'Aujourd’hui', 'اليوم');
export const tomorrow = text('Tomorrow', 'Demain', 'غدًا');
/** Of a part of the plan. */
export const done = text('Done', 'Fait', 'تم');
export const exam = text('Exam', 'Examen', 'الامتحان');
/** {day} is a date like “Fri, Jan 1”. */
export const examOn = text('Exam {day}', 'Examen le {day}', 'الامتحان {day}');
/** A day without study, as the learner wants it. */
export const keptFree = text('Kept free', 'Jour libre', 'يوم فارغ');
export const useDay = text('Use this day', 'Utiliser ce jour', 'الدراسة في هذا اليوم');
export const examWas = text(
  'The exam was on {day}.',
  'L’examen a eu lieu le {day}.',
  'كان الامتحان في {day}.',
);
export const allDone = text(
  'Everything in this plan is done.',
  'Tout est terminé dans ce programme.',
  'أنهيتَ كل ما في هذه الخطة.',
);
export const nothing = text('Nothing planned.', 'Rien de prévu.', 'لا شيء لهذا اليوم.');
/** Why something has no day, up to `isUseful`. All of the times are like “45 min”. */
export const tooFar = text(
  'At this pace it is more than a year away.',
  'À ce rythme, ce sera dans plus d’un an.',
  'بهذه السرعة، لن يأتي دوره إلا بعد أكثر من سنة.',
);
export const noDaysLeft = text(
  'There is no day left in the plan before the exam.',
  'Il ne reste aucun jour dans le programme avant l’examen.',
  'لم يبقَ أي يوم في الخطة قبل الامتحان.',
);
export const full = text(
  'Needs {needed}, and every day of the plan is full.',
  'Il faut {needed}, et tous les jours du programme sont pleins.',
  'يحتاج إلى {needed}، وكل أيام الخطة ممتلئة.',
);
export const tooLittle = text(
  'Needs {needed}. Only {free} is free.',
  'Il faut {needed}. Temps libre : {free} seulement.',
  'يحتاج إلى {needed}. الوقت المتاح: {free} فقط.',
);
export const longestTooLong = text(
  'Its longest part needs {longest}, but at most {most} is free on one day.',
  'Sa plus longue partie demande {longest}, mais il reste au plus {most} sur une même journée.',
  'يحتاج أطول جزء منه إلى {longest}، لكن أقصى وقت متاح في يوم واحد هو {most}.',
);
export const tooLong = text(
  'Needs {needed}, but at most {most} is free on one day.',
  'Il faut {needed}, mais il reste au plus {most} sur une même journée.',
  'يحتاج إلى {needed}، لكن أقصى وقت متاح في يوم واحد هو {most}.',
);
export const repeat = text(
  'It comes back at least two days after the last work on the topic, and no day after that has room.',
  'La révision vient au moins deux jours après la dernière séance sur ce sujet, et aucun jour n’a de place ensuite.',
  'تكون المراجعة بعد يومين على الأقل من آخر دراسة للموضوع، ولا يوجد بعد ذلك يوم فيه وقت كافٍ.',
);
export const order = text(
  'Needs {needed}. The time that is free does not fit its steps in order.',
  'Il faut {needed}. Le temps libre ne permet pas de garder ses étapes dans l’ordre.',
  'يحتاج إلى {needed}. الأوقات المتاحة لا تكفي لخطواته بالترتيب.',
);
export const isExtra = text(
  'It is marked as extra.',
  'Noté comme un complément.',
  'هذا جزء إضافي.',
);
export const isUseful = text(
  'It is marked as useful, not essential.',
  'Noté comme utile, pas essentiel.',
  'هذا مفيد، لكنه ليس أساسيًا.',
);
/** Over what is left once the exam has passed. */
export const notDone = text('Not done', 'Pas fait', 'لم ينتهِ بعد');
export const noRoom = text(
  'Does not fit before the exam',
  'Pas de place avant l’examen',
  'الوقت لا يكفي له قبل الامتحان',
);
export const noDay = text('No day yet', 'Pas encore de jour', 'دون يوم محدد');
/** “Put back” comes after it. */
export const leftOut = text('Left out: {items}', 'Laissé de côté : {items}', 'مستبعد: {items}');
export const putBack = text('Put back', 'Remettre', 'إرجاع');
export const earlier = text('Earlier days', 'Jours précédents', 'الأيام السابقة');
export const topics = text('Topics', 'Sujets', 'المواضيع');
/** Study time a topic still needs. */
export const left = text('{duration} left', 'Encore {duration}', 'بقي {duration}');
export const change = text('Change', 'Modifier', 'تغيير');
/** Read aloud: the button that changes how well a topic is known. */
export const stateOf = text(
  'State of {topic}: {state}',
  'Niveau de « {topic} » : {state}',
  'مستوى {topic}: {state}',
);
/** Beside the state that a topic has, in the list of all states. */
export const stateNow = text('Now', 'Actuel', 'الحالي');
export const pages = text('pp. {from}–{to}', 'p. {from}–{to}', 'ص {from}–{to}');
export const page = text('p. {page}', 'p. {page}', 'ص {page}');
/** Over “Leave out of the plan” and a list of days. */
export const moveOrLeaveOut = text(
  'Move or leave out',
  'Déplacer ou laisser de côté',
  'نقل أو استبعاد',
);
export const leaveOut = text('Leave out of the plan', 'Laisser de côté', 'استبعاد من الخطة');
export const anotherDay = text('Another day', 'Un autre jour', 'يوم آخر');
export const optionsFor = text('Options for {name}', 'Options de « {name} »', 'خيارات {name}');
/** A question on the topic comes after it. */
export const byTheEnd = text(
  'By the end you can answer:',
  'À la fin, vous pourrez répondre à :',
  'في النهاية ستستطيع الإجابة عن:',
);
export const lastQuiz = text(
  'Last quiz: {right} of {total} right, {day}',
  'Dernier quiz : {right} sur {total}, {day}',
  'آخر اختبار: {right} من {total}، {day}',
);
/** {words} are theirs, or the tutor’s for them. “Remove” comes after it. */
export const youSaid = text('You said: {words}', 'Vous avez dit : {words}', 'من كلامك: {words}');
export const remove = text('Remove', 'Retirer', 'إزالة');
export const goToDay = text('Go to a day', 'Aller à un jour', 'الانتقال إلى يوم');
/** “See why” comes after it. */
export const doesNotFit = text(
  'Does not fit before the exam: {topics}',
  'Pas de place avant l’examen pour : {topics}',
  'الوقت لا يكفي قبل الامتحان: {topics}',
);
export const seeWhy = text('See why', 'Voir pourquoi', 'معرفة السبب');
/** What a change did, up to `redone`. */
export const examIs = text(
  'The exam is on {day}.',
  'L’examen a lieu le {day}.',
  'الامتحان في {day}.',
);
export const noExamDate = text(
  'There is no exam date.',
  'Il n’y a pas de date d’examen.',
  'لا تاريخ للامتحان.',
);
export const timeIs = text(
  'Time per day: {duration}.',
  'Temps par jour : {duration}.',
  'الوقت في اليوم: {duration}.',
);
export const daysAre = text('Days: {days}.', 'Jours : {days}.', 'الأيام: {days}.');
export const dayFree = text('{day} is kept free.', 'Le {day} reste libre.', 'يبقى {day} فارغًا.');
export const dayBack = text(
  '{day} is back in the plan.',
  'Le {day} est de nouveau dans le programme.',
  'عاد {day} إلى الخطة.',
);
export const moved = text(
  '“{name}” is now on {day}.',
  '« {name} » est maintenant prévu le {day}.',
  'نُقل «{name}» إلى {day}.',
);
export const laterMoved = text(
  'The steps after it moved too.',
  'Les étapes suivantes ont aussi été déplacées.',
  'ونُقلت الخطوات التي بعده أيضًا.',
);
export const isLeftOut = text(
  '“{name}” is left out.',
  '« {name} » est laissé de côté.',
  'استُبعد «{name}» من الخطة.',
);
export const isBack = text(
  '“{name}” is back in the plan.',
  '« {name} » est de nouveau dans le programme.',
  'عاد «{name}» إلى الخطة.',
);
export const stateIs = text('{topic}: {state}.', '{topic} : {state}.', '{topic}: {state}.');
export const added = text('“{name}” was added.', '« {name} » a été ajouté.', 'أُضيف «{name}».');
export const changed = text('“{name}” was changed.', '« {name} » a été modifié.', 'عُدّل «{name}».');
export const caughtUp = text(
  'What was left from earlier days has a new day.',
  'Ce qui restait des jours précédents a été reporté.',
  'ما تبقى من الأيام السابقة نُقل إلى يوم جديد.',
);
export const wasLeft = text(
  'Some work was left from earlier days.',
  'Il restait du travail des jours précédents.',
  'بقي عمل من الأيام السابقة.',
);
/** Once work was left on several days. It asks, and two buttons answer: up to `suitsMe`. */
export const wasAWhile = text(
  'It has been a while, so what was left has new days. Do they suit you?',
  'Cela fait un moment : ce qui restait a été réparti sur de nouveaux jours. Cela vous convient-il ?',
  'مرّ بعض الوقت، فنُقل ما تبقى إلى أيام جديدة. هل هذا مناسب؟',
);
export const changeInChat = text(
  'Change it in a chat',
  'Modifier dans une discussion',
  'تعديلها في محادثة',
);
/** Goes to the tutor as the learner’s message. {plan} is the name of the plan, which leads to it. */
export const pleaseSuitMe = text(
  'I haven’t studied for a while. Help me change {plan} so that it suits me again.',
  'Je n’ai pas étudié depuis un moment. Aide-moi à adapter {plan}.',
  'لم أدرس منذ فترة. ساعدني على تعديل {plan} لتناسبني من جديد.',
);
export const suitsMe = text('Keep it like this', 'Garder ainsi', 'إبقاؤها هكذا');
/** What a change did: work was done early, and what comes after is sooner now. */
export const movedUp = text(
  'What comes next has moved up.',
  'La suite a été avancée.',
  'قُدّم موعد ما يأتي بعد ذلك.',
);
export const moveUp = text('Move it up', 'Avancer la suite', 'تقديمه');
export const leaveIt = text('Leave it', 'Laisser ainsi', 'تركه كما هو');
export const redone = text(
  'The plan was made again.',
  'Le programme a été refait.',
  'أُعيد وضع الخطة.',
);
export const noLongerFits = text(
  'No longer fits: {topics}.',
  'Il n’y a plus de place pour : {topics}.',
  'لم يعد الوقت يكفي: {topics}.',
);
export const fitsAgain = text(
  'Fits again: {topics}.',
  'Il y a de nouveau de la place pour : {topics}.',
  'صار الوقت يكفي من جديد: {topics}.',
);
export const undo = text('Undo', 'Annuler', 'تراجع');
export const dismiss = text('Dismiss', 'Fermer', 'إغلاق');
export const addReview = text(
  'Add a final review',
  'Ajouter une révision finale',
  'أضف مراجعة نهائية',
);
/** Goes to the tutor as the learner’s message. {plan} is the name of the plan, which leads to it. */
export const pleaseAddReview = text(
  'Add a final review to {plan}.',
  'Ajoute une révision finale à {plan}.',
  'أضف مراجعة نهائية إلى {plan}.',
);
export const everyDay = text(
  '{duration} every day',
  '{duration} tous les jours',
  '{duration} كل يوم',
);
export const onDays = text('{duration}, {days}', '{duration}, {days}', '{duration}، {days}');
export const changeTime = text(
  'Change study time…',
  'Modifier le temps d’étude…',
  'تغيير وقت الدراسة…',
);
export const changeExam = text(
  'Change exam date…',
  'Modifier la date d’examen…',
  'تغيير تاريخ الامتحان…',
);
export const addExam = text(
  'Add an exam date…',
  'Ajouter une date d’examen…',
  'إضافة تاريخ الامتحان…',
);
export const studyTime = text('Study time', 'Temps d’étude', 'وقت الدراسة');
export const examDate = text('Exam date', 'Date de l’examen', 'تاريخ الامتحان');
export const newDaysBeforeExam = text(
  'What is left to do gets new days, as far as it fits before the exam.',
  'Ce qui reste à faire est réparti sur de nouveaux jours, dans la limite du temps avant l’examen.',
  'يُوزَّع ما تبقّى على أيام جديدة بقدر ما يسمح الوقت قبل الامتحان.',
);
export const newDays = text(
  'What is left to do gets new days.',
  'Ce qui reste à faire est réparti sur de nouveaux jours.',
  'يُوزَّع ما تبقّى على أيام جديدة.',
);
/** Beside what a change would make of the plan. */
export const yourPlan = text('Your plan', 'Votre plan', 'خطتك');
/** What comes of a choice, before it is made: on how many days there is work, up to `lastOne`. */
export const fitsOnDays: TranslatedCount = {
  en: { one: 'Everything fits on {count} day.', other: 'Everything fits on {count} days.' },
  fr: { one: 'Tout tient sur {count} jour.', other: 'Tout tient sur {count} jours.' },
  ar: {
    one: 'الوقت يكفي لكل شيء في يوم واحد.',
    two: 'الوقت يكفي لكل شيء في يومين.',
    few: 'الوقت يكفي لكل شيء في {count} أيام.',
    other: 'الوقت يكفي لكل شيء في {count} يومًا.',
  },
};
export const lastOne = text('The last one is {day}.', 'Le dernier est le {day}.', 'آخرها {day}.');
/** After it, when a part is longer than the time they have: it gets a day of its own. */
export const longerDays = text(
  'Some days take longer: up to {duration}.',
  'Certains jours demandent plus de temps : jusqu’à {duration}.',
  'بعض الأيام تحتاج إلى وقت أطول، حتى {duration}.',
);
/** Under “1 hr, Monday – Saturday”. {duration} is a time such as “6 hr”. */
export const perWeek = text('{duration} a week', '{duration} par semaine', '{duration} في الأسبوع');
export const notSaved = text(
  'Couldn’t save that. Try again.',
  'Impossible d’enregistrer ce choix. Réessayez.',
  'تعذّر حفظ هذا الاختيار. حاول مرة أخرى.',
);
export const cancel = text('Cancel', 'Annuler', 'إلغاء');
export const update = text('Update plan', 'Mettre à jour', 'تحديث الخطة');
export const noExam = text('No exam', 'Pas d’examen', 'لا امتحان');
export const timePerDay = text('Time per day', 'Temps par jour', 'الوقت في اليوم');
export const days = text('Days', 'Jours', 'الأيام');
export const startHere = text('Start here', 'Commencer ici', 'البدء من هنا');
export const again = text('Do it again', 'Refaire', 'مرة أخرى');
/** Takes the tick off. */
export const notDoneYet = text('Not done yet', 'Décocher', 'لم أنتهِ بعد');
export const markDone = text('Mark as done', 'Marquer comme fait', 'أنهيتُ هذا');
export const movedFrom = text('Moved from {day}', 'Déplacé du {day}', 'نُقل من {day}');

/** Several parts were moved: {name} is the first one, and {count} more. */
export const movedWithMore: TranslatedCount = {
  en: {
    one: '“{name}” and {count} other thing are now on {day}.',
    other: '“{name}” and {count} other things are now on {day}.',
  },
  fr: {
    one: '« {name} » et {count} autre élément sont maintenant prévus le {day}.',
    other: '« {name} » et {count} autres éléments sont maintenant prévus le {day}.',
  },
  ar: {
    zero: 'أصبح «{name}» في {day}.',
    one: 'أصبح «{name}» ومعه شيء آخر في {day}.',
    two: 'أصبح «{name}» ومعه شيئان آخران في {day}.',
    few: 'أصبح «{name}» ومعه {count} أشياء أخرى في {day}.',
    many: 'أصبح «{name}» ومعه {count} شيئًا آخر في {day}.',
    other: 'أصبح «{name}» ومعه {count} شيء آخر في {day}.',
  },
};

/** The work of so many days ahead is done. Two buttons answer: “Move it up” and “Leave it”. */
export const isAhead: TranslatedCount = {
  en: {
    one: 'You are a day ahead. Move what comes next up?',
    other: 'You are {count} days ahead. Move what comes next up?',
  },
  fr: {
    one: 'Vous avez un jour d’avance. Avancer la suite ?',
    other: 'Vous avez {count} jours d’avance. Avancer la suite ?',
  },
  ar: {
    zero: 'أُنجز العمل قبل موعده. هل يُقدَّم ما يأتي بعده؟',
    one: 'أُنجز عمل يوم قبل موعده. هل يُقدَّم ما يأتي بعده؟',
    two: 'أُنجز عمل يومين قبل موعده. هل يُقدَّم ما يأتي بعده؟',
    few: 'أُنجز عمل {count} أيام قبل موعده. هل يُقدَّم ما يأتي بعده؟',
    many: 'أُنجز عمل {count} يومًا قبل موعده. هل يُقدَّم ما يأتي بعده؟',
    other: 'أُنجز عمل {count} يوم قبل موعده. هل يُقدَّم ما يأتي بعده؟',
  },
};

/** How well a topic is known. */
export const states: Record<PlanTopicState, Translated> = {
  solid: text('Solid', 'Maîtrisé', 'مفهوم'),
  shaky: text('Shaky', 'Fragile', 'للمراجعة'),
  unchecked: text('Not checked', 'Non testé', 'لم يُختبر'),
  new: text('Not started', 'Pas commencé', 'لم يبدأ'),
};
export const kinds: Record<PlanItemKind, Translated> = {
  read: text('Reading', 'Lecture', 'قراءة'),
  quiz: text('Quiz', 'Quiz', 'اختبار'),
  practice: text('Practice in the chat', 'Exercice dans la discussion', 'تدريب في المحادثة'),
};
/** What a step is done in. A reading is said by its pages. */
export const stepKinds: Record<Exclude<PlanStepKind, 'read'>, Translated> = {
  note: text('Note', 'Note', 'ملاحظة'),
  board: text('By hand', 'À la main', 'باليد'),
  talk: text('With Fairuz', 'Avec Fairuz', 'مع فيروز'),
  quiz: text('Quiz', 'Quiz', 'اختبار'),
  search: text('Search', 'Recherche', 'بحث'),
  away: text('Off the screen', 'Hors écran', 'بعيدًا عن الشاشة'),
};
/** How many topics are well known, for Projects Home. */
export const solidOf = text(
  '{solid} of {total} solid',
  'Maîtrisés : {solid} sur {total}',
  'مفهومة: {solid} من {total}',
);
