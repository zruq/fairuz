import type { Translated, TranslatedCount } from 'fairuz';

const text = (en: string, fr: string, ar: string): Translated => ({ en, fr, ar });

export const terms: TranslatedCount = {
  en: { one: '{count} term', other: '{count} terms' },
  fr: { one: '{count} terme', other: '{count} termes' },
  ar: {
    zero: 'لا مصطلحات',
    one: 'مصطلح واحد',
    two: 'مصطلحان',
    few: '{count} مصطلحات',
    many: '{count} مصطلحًا',
    other: '{count} مصطلح',
  },
};
/** Before what shows a term at work. */
export const examplesOf: TranslatedCount = {
  en: { one: 'Example', other: 'Examples' },
  fr: { one: 'Exemple', other: 'Exemples' },
  ar: { one: 'مثال', two: 'مثالان', other: 'أمثلة' },
};
/** Before what readers get wrong about a term. */
export const watchOut = text('Watch out', 'Attention', 'انتبه');

export const findTerm = text('Find a term', 'Rechercher un terme', 'ابحث عن مصطلح');
export const clearSearch = text('Clear search', 'Effacer la recherche', 'مسح البحث');
export const noTerm = text('No term like that.', 'Aucun terme de ce nom.', 'لا يوجد مصطلح كهذا.');
export const noTerms = text(
  'There are no terms here yet.',
  'Il n’y a pas encore de termes ici.',
  'لا توجد مصطلحات هنا بعد.',
);
export const order = text('Order', 'Ordre', 'الترتيب');
/** The terms as the book brings them in. */
export const asInBook = text('As in the book', 'Comme dans le livre', 'كما في الكتاب');
export const byLetter = text('A to Z', 'De A à Z', 'أبجديًا');
/** Covers what the terms mean, to recall it. */
export const hideMeanings = text('Hide meanings', 'Masquer les définitions', 'إخفاء المعاني');
/** A line between the terms: those above come before the page the learner has open. */
export const here = text(
  'You’re on page {page}',
  'Vous êtes à la page {page}',
  'أنت في الصفحة {page}',
);

export const askToAdd = text(
  'Ask Fairuz to add it',
  'Demander à Fairuz de l’ajouter',
  'اطلب من فيروز إضافته',
);
/** Goes to the tutor as the learner’s message. */
export const pleaseAdd = text(
  'Add “{term}” to the glossary “{glossary}”.',
  'Ajoute « {term} » au glossaire « {glossary} ».',
  'أضف «{term}» إلى قائمة المصطلحات «{glossary}».',
);

export const editTerm = text('Edit term', 'Modifier le terme', 'تعديل المصطلح');
export const term = text('Term', 'Terme', 'المصطلح');
export const otherNames = text('Other names', 'Autres noms', 'أسماء أخرى');
/** In a field without any. */
export const otherNamesHint = text(
  'Other names, separated by commas',
  'Autres noms, séparés par des virgules',
  'أسماء أخرى، بينها فواصل',
);
export const meaning = text('Meaning', 'Définition', 'المعنى');
export const examples = text('Examples', 'Exemples', 'أمثلة');
/** These three stand in an empty field, and say what goes there. */
export const meaningHint = text('What it means here', 'Ce que ce mot veut dire ici', 'معناه هنا');
export const exampleHint = text(
  'A sentence that uses it',
  'Une phrase où ce mot est utilisé',
  'جملة تستخدم هذه الكلمة',
);
export const warningHint = text(
  'A mistake that is easy to make',
  'Une erreur facile à faire',
  'خطأ يسهل الوقوع فيه',
);
export const addExample = text('Add an example', 'Ajouter un exemple', 'إضافة مثال');
/** One more thing to watch out for with a term. */
export const addWarning = text('Add another', 'Ajouter une mise en garde', 'إضافة تنبيه آخر');
/** Asks once more before it is gone. */
export const deleteTermFirst = text('Delete term…', 'Supprimer le terme…', 'حذف المصطلح…');
export const deleteTerm = text('Delete term', 'Supprimer le terme', 'حذف المصطلح');
export const cancel = text('Cancel', 'Annuler', 'إلغاء');
export const save = text('Save', 'Enregistrer', 'حفظ');
