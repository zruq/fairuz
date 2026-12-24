import type { Translated, TranslatedCount } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

/** Above the list of links, where a map is copied as text. */
export const connections = text('How they connect', 'Comment tout se relie', 'كيف تترابط');

/** Above the text of a story’s map. `page` is a link such as “p. 180”. */
export const nothingAfter = text(
  'Holds nothing from after {page}.',
  'Ne contient rien de ce qui vient après {page}.',
  'لا تحتوي على شيء مما يأتي بعد {page}.',
);

export const page = text('p. {page}', 'p. {page}', 'ص {page}');
/** Beside the part of the book that the learner has open. */
export const here = text('You’re on p. {page}', 'Vous êtes à la p. {page}', 'أنت في الصفحة {page}');
/** Beside a part of the book whose pages were never open in Fairuz. */
export const notOpened = text('Not opened yet', 'Pas encore ouvert', 'لم يُفتح بعد');
export const nothingYet = text(
  'There is nothing on this map yet.',
  'Il n’y a encore rien sur cette carte.',
  'لا يوجد شيء على هذه الخريطة بعد.',
);

/** The learner's answers to quiz questions on an idea. */
export const answeredLastRight: TranslatedCount = {
  en: {
    one: 'Answered once in a quiz, and right.',
    other: 'Answered {count} times in quizzes, the last time right.',
  },
  fr: {
    one: 'Une réponse dans un quiz, juste.',
    other: '{count} réponses dans des quiz, la dernière juste.',
  },
  ar: {
    one: 'إجابة واحدة في اختبار، وهي صحيحة.',
    two: 'إجابتان في الاختبارات، والأخيرة صحيحة.',
    few: '{count} إجابات في الاختبارات، والأخيرة صحيحة.',
    many: '{count} إجابة في الاختبارات، والأخيرة صحيحة.',
    other: '{count} إجابة في الاختبارات، والأخيرة صحيحة.',
  },
};
export const answeredLastWrong: TranslatedCount = {
  en: {
    one: 'Answered once in a quiz, and wrong.',
    other: 'Answered {count} times in quizzes, the last time wrong.',
  },
  fr: {
    one: 'Une réponse dans un quiz, fausse.',
    other: '{count} réponses dans des quiz, la dernière fausse.',
  },
  ar: {
    one: 'إجابة واحدة في اختبار، وهي خاطئة.',
    two: 'إجابتان في الاختبارات، والأخيرة خاطئة.',
    few: '{count} إجابات في الاختبارات، والأخيرة خاطئة.',
    many: '{count} إجابة في الاختبارات، والأخيرة خاطئة.',
    other: '{count} إجابة في الاختبارات، والأخيرة خاطئة.',
  },
};
/** Before a mistake of the learner's that is still open. */
export const openMistake = text('Open mistake', 'Erreur à revoir', 'خطأ لم يُعالَج بعد');
/** What the learner said that showed the mistake. */
export const said = text('“{said}”', '« {said} »', '«{said}»');
/** Before a chat that was about the idea. */
export const chatAbout = text('Chat about it', 'Discussion à ce sujet', 'محادثة عنه');

export const ask = text('Ask', 'Demander', 'اسأل');
/** Put in the message box, for the learner to send. */
export const askAbout = text(
  'Can you help me understand “{idea}”?',
  'Peux-tu m’aider à comprendre « {idea} » ?',
  'هل يمكنك مساعدتي على فهم «{idea}»؟',
);
/** The same for a link that came without a question of its own. */
export const askHow = text(
  'How are “{from}” and “{to}” connected?',
  'Quel est le lien entre « {from} » et « {to} » ?',
  'ما الصلة بين «{from}» و«{to}»؟',
);
export const quizMe = text('Quiz me', 'Interroge-moi', 'اختبرني');
/** Sent as the learner’s message. */
export const quizMeOn = text(
  'Quiz me on “{idea}” with a few short questions, also on how it connects to what is around it on the map.',
  'Interroge-moi sur « {idea} » avec quelques questions courtes, aussi sur ses liens avec ce qui l’entoure sur la carte.',
  'اختبرني في «{idea}» ببعض الأسئلة القصيرة، وأيضًا في صلته بما حوله على الخريطة.',
);
/** What the tutor is told is open on the map. The learner can read it too. */
export const chosen = text(
  'Chosen on the map: {idea}',
  'Choisi sur la carte : {idea}',
  'المختار على الخريطة: {idea}',
);

/** The button on the map, and what it says to the tutor. */
export const walk = text('Walk me through it', 'Me guider pas à pas', 'اشرحها خطوة بخطوة');
export const walkMe = text(
  'Walk me through this map, step by step.',
  'Guide-moi à travers cette carte, pas à pas.',
  'اشرح لي هذه الخريطة خطوة بخطوة.',
);
/** Also what it says to the tutor. */
export const next = text('Next', 'Suivant', 'التالي');
/** They leave in the middle. It says what comes of that, for who points at it. */
export const exit = text('Exit', 'Quitter', 'خروج');
export const exitTo = text(
  'Shows the whole map. You can go on from here later.',
  'Affiche toute la carte. Vous pourrez reprendre ici plus tard.',
  'يُظهر الخريطة كلها. يمكنك المتابعة من هنا لاحقًا.',
);
export const resume = text('Resume', 'Reprendre', 'متابعة');
export const startOver = text('Start over', 'Recommencer', 'البدء من جديد');
/** What that says to the tutor. */
export const walkMeAgain = text(
  'Walk me through this map again, from the start.',
  'Guide-moi de nouveau à travers cette carte, depuis le début.',
  'اشرح لي هذه الخريطة خطوة بخطوة من جديد، من البداية.',
);
export const done = text('Done', 'Terminé', 'تم');
export const showAll = text('Show all', 'Tout afficher', 'إظهار الكل');
/** How many of the ideas on the map are in sight. */
export const inSight = text('{count} of {all}', '{count} sur {all}', '{count} من {all}');
/** What the tutor is told is in sight, while the rest is hidden. The learner can read it too. */
export const shown = text(
  'Shown on the map ({count} of {all}): {ideas}',
  'Affiché sur la carte ({count} sur {all}) : {ideas}',
  'الظاهر على الخريطة ({count} من {all}): {ideas}',
);
/** The same while the tutor goes through it with them, and when they left that in the middle. */
export const walking = text(
  'Going through the map step by step, {count} of {all} shown: {ideas}',
  'Parcours de la carte pas à pas, {count} sur {all} affichés : {ideas}',
  'شرح الخريطة خطوة بخطوة، الظاهر {count} من {all}: {ideas}',
);
export const leftAt = text(
  'Going through the map step by step was left at {count} of {all}: {ideas}',
  'Parcours de la carte pas à pas interrompu à {count} sur {all} : {ideas}',
  'توقّف شرح الخريطة خطوة بخطوة عند {count} من {all}: {ideas}',
);
/** The same for a link whose words are covered, for the learner to say them. */
export const withoutWords = text(
  'A link without its words: {from} – {to}',
  'Un lien sans ses mots : {from} – {to}',
  'رابط بدون كلماته: {from} – {to}',
);
/** The same for one that they had a look at in place of an answer. */
export const lookedUp = text(
  'Looked up on the map: {link}',
  'Consulté sur la carte : {link}',
  'اطُّلع عليه في الخريطة: {link}',
);

/** Once they have moved something: Fairuz arranges the map again. */
export const tidy = text('Tidy up', 'Ranger', 'ترتيب');
export const tidyTo = text(
  'Puts everything back where Fairuz would have it',
  'Remet tout là où Fairuz le placerait',
  'يعيد كل شيء إلى حيث يضعه فيروز',
);
export const undoTidy = text('Undo', 'Annuler', 'تراجع');
