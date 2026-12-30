import {
  type AssessmentItem,
  type AssessmentPayload,
  type Crop,
  drawingAddress,
  drawingIdOf,
  type PictureInText,
  pictureIdIn,
  pictureLink,
  picturesIn,
  replacePictures,
} from '@fairuz/contracts';
import { existsSync } from 'node:fs';
import type { FairuzDatabase } from '../db.ts';
import type { ProviderAttachment } from '../providers/types.ts';
import type { LibraryService } from '../resources/library-service.ts';

/** Where a model gets a picture, for the descriptions of the tools that take one. */
export const PICTURE_SOURCES =
  'a plot or an image that run_python_sandbox made (its drawingId), a figure or a part of a page that you cut out with crop_region (its cropId, as `fairuz-crop:<cropId>`), or a picture the learner attached (its drawingId)';

type NamedPicture = { drawingId: string } | { crop: Crop } | { problem: string };

/** What a picture is that a model names in a text, or what it should do instead. */
export function pictureNamed(
  db: FairuzDatabase,
  projectId: string,
  { words, address }: PictureInText,
): NamedPicture {
  const id = pictureIdIn(address);
  if (!id) {
    return {
      problem: `${address || 'a picture without an address'} can’t be shown, only pictures that are in Fairuz: ${PICTURE_SOURCES}.`,
    };
  }
  if (!words.trim()) {
    return {
      problem: `the picture ${id} has no description. Say what is to be seen between [ and ], for those who can’t see it.`,
    };
  }
  if (db.getDrawing(id)?.projectId === projectId) return { drawingId: id };
  const crop = db.getCrop(id);
  if (crop?.projectId !== projectId) {
    return { problem: `there is no picture ${id} in this project. Use ${PICTURE_SOURCES}.` };
  }
  return crop.imagePath && existsSync(crop.imagePath)
    ? { crop }
    : {
        problem: `${id} is a passage without a picture. Cut out what you mean with crop_region, and use the cropId that it returns.`,
      };
}

type ChangeText = (text: string) => string;

/** A question with something else in all that is said in it. */
const withTexts = (item: AssessmentItem, change: ChangeText): AssessmentItem => ({
  ...item,
  prompt: change(item.prompt),
  choices: item.choices.map((choice) => ({
    ...choice,
    text: change(choice.text),
    ...(choice.why ? { why: change(choice.why) } : {}),
  })),
  hints: item.hints.map(change),
  ...(item.rubric ? { rubric: change(item.rubric) } : {}),
  ...(item.expectedAnswer ? { expectedAnswer: change(item.expectedAnswer) } : {}),
  ...(item.explanation ? { explanation: change(item.explanation) } : {}),
});

const textsRead = ({ prompt, choices }: AssessmentItem) => [prompt, ...choices.map((c) => c.text)];

/**
 * The quiz with pictures that stay. A part of a page becomes a picture of its own, since the file, the
 * highlight and the chat that it is from can be deleted. Throws with all that is wrong, for the model to
 * put right in one go.
 */
export function withOwnPictures(
  { db, library }: { db: FairuzDatabase; library: Pick<LibraryService, 'keepPicture'> },
  projectId: string,
  quiz: AssessmentPayload,
): AssessmentPayload {
  const problems = new Set<string>();
  const inPlaceOf =
    (of: string): ChangeText =>
    (text) =>
      replacePictures(text, (picture, link) => {
        const found = pictureNamed(db, projectId, picture);
        if ('problem' in found) {
          problems.add(`${of}: ${found.problem}`);
          return link;
        }
        const id = 'crop' in found ? library.keepPicture(found.crop).id : found.drawingId;
        return pictureLink(picture.words, drawingAddress(id));
      });
  const items = quiz.items.map((item) => {
    const own = withTexts(item, inPlaceOf(`Question ${item.id}`));
    if (item.citation) return own;
    // The learner is told where a figure is from, once they have answered.
    const [from] = textsRead(item)
      .flatMap(picturesIn)
      .flatMap((picture) => {
        const found = pictureNamed(db, projectId, picture);
        return 'crop' in found ? [found.crop] : [];
      });
    if (!from) return own;
    return { ...own, citation: { resourceId: from.resourceId, pageNum: from.pageNum } };
  });
  const instructions = inPlaceOf('The instructions')(quiz.instructions);
  if (problems.size > 0) throw new Error(['Nothing was saved.', ...problems].join('\n'));
  return { ...quiz, instructions, items };
}

export interface QuestionPicture {
  drawingId: string;
  /** What it belongs to, for an AI: the text only has its id. */
  place: string;
}

const picturesAt = (place: string, text = ''): QuestionPicture[] =>
  picturesIn(text).flatMap(({ address }) => {
    const drawingId = drawingIdOf(address);
    return drawingId ? [{ drawingId, place }] : [];
  });

/** What the learner sees with a question before they answer. */
export const picturesRead = ({ prompt, choices }: AssessmentItem): QuestionPicture[] => [
  ...picturesAt('the question itself', prompt),
  ...choices.flatMap(({ id, text }) => picturesAt(`choice ${id}`, text)),
];

/** What is only shown later, or to whoever marks it. */
export const picturesBehind = (item: AssessmentItem): QuestionPicture[] => [
  ...item.hints.flatMap((hint, i) => picturesAt(`hint ${i + 1}`, hint)),
  ...picturesAt('the model answer', item.expectedAnswer),
  ...picturesAt('the explanation', item.explanation),
  ...picturesAt('the rubric', item.rubric),
  ...item.choices.flatMap(({ id, why }) => picturesAt(`why, at choice ${id}`, why)),
];

/** To go along with a text that has the question, where each is called by its address. */
export function pictureAttachments(
  db: FairuzDatabase,
  projectId: string,
  pictures: readonly QuestionPicture[],
): ProviderAttachment[] {
  // One that is there twice belongs to where it is first.
  const each = pictures.filter(
    ({ drawingId }, i) => pictures.findIndex((one) => one.drawingId === drawingId) === i,
  );
  return each.flatMap(({ drawingId, place }) => {
    const drawing = db.getDrawing(drawingId);
    if (drawing?.projectId !== projectId) return [];
    return [
      {
        id: drawingId,
        resourceTitle: 'Picture of a quiz question',
        pageNum: 1,
        captureKind: 'drawing' as const,
        extractedText: '',
        imagePath: drawing.imagePath,
        mimeType: drawing.mimeType,
        name: `${drawingAddress(drawingId)}, a picture of ${place}`,
      },
    ];
  });
}
