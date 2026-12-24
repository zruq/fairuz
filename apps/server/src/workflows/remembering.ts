import {
  appendNoteLine,
  noteHasLine,
  PROFILE_PROMPT_MAX_CHARS,
  type Project,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
  type RememberedIn,
  type RememberPlace,
  rememberSuggestion,
  type ThreadMessage,
  withoutNoteLine,
  withRememberAnswer,
  withSentencesReplaced,
} from '@fairuz/contracts';
import type { FairuzDatabase } from '../db.ts';
import type { ProfileService } from '../resources/profile-service.ts';
import { userError } from '../user-error.ts';

interface Notes {
  db: FairuzDatabase;
  profile: ProfileService;
}

/** The learner's note about themselves, or what they told the tutor for this project. */
function noteIn({ db, profile }: Notes, place: RememberPlace, projectId: string) {
  if (place === 'project') {
    return {
      text: db.getProject(projectId)?.tutorNote ?? '',
      mostChars: PROJECT_TUTOR_NOTE_MAX_CHARS,
      write: (tutorNote: string) => void db.updateProject(projectId, { tutorNote }),
    };
  }
  const { content, version } = profile.getProfile();
  return {
    text: content,
    // It can be longer, but the tutor reads no further.
    mostChars: PROFILE_PROMPT_MAX_CHARS,
    write: (text: string) => void profile.updateProfile(text, version),
  };
}

/**
 * Carries out what the learner decided on the line a reply offers to remember: writes it in
 * the note they picked, in the place of what it corrects there, or takes back what it wrote. A line
 * the learner had themselves is never touched. `project` is set when its note may have changed.
 */
export function answerSuggestion(
  notes: Notes,
  request: { threadId: string; messageId: string; answer: RememberedIn | null },
): { message: ThreadMessage; project: Project | null } {
  const { db } = notes;
  const thread = db.getThread(request.threadId);
  if (!thread) throw userError('chat_not_found', {}, `Thread not found: ${request.threadId}`);
  const message = db.listMessages(thread.id).find(({ id }) => id === request.messageId);
  const suggestion = message && rememberSuggestion(message.steps);
  if (!suggestion) throw new Error(`Message ${request.messageId} offers nothing to remember`);
  const { line, replaces = '', answer: before, wrote: wroteBefore } = suggestion;
  let { answer } = request;
  let [wrote, replaced] = [false, false];
  if (answer === before) return { message, project: null };

  if (answer === 'project' || answer === 'everywhere') {
    const note = noteIn(notes, answer, thread.projectId);
    // Gone by now, or in the other note: then it stands beside what that one says.
    const changed = withSentencesReplaced(note.text, replaces, line);
    if (changed !== null || !noteHasLine(note.text, line)) {
      const next = changed ?? appendNoteLine(note.text, line);
      const isLonger = next.length > note.text.length;
      if (isLonger && next.trim().length > note.mostChars) {
        throw userError('tutor_note_full', { note: answer }, 'No room left in the note');
      }
      note.write(next);
      [wrote, replaced] = [true, changed !== null];
    }
  }
  if (wroteBefore && (before === 'project' || before === 'everywhere')) {
    const note = noteIn(notes, before, thread.projectId);
    const asBefore = suggestion.replaced
      ? withSentencesReplaced(note.text, line, replaces)
      : withoutNoteLine(note.text, line);
    if (asBefore !== null) note.write(asBefore);
    // They have changed it there: offered again, the note could say it twice.
    else answer ??= 'dismissed';
  }
  const steps = withRememberAnswer(message.steps, { answer, wrote, replaced });
  return {
    message: db.setMessageSteps(message.id, steps) ?? message,
    project: answer === 'project' || before === 'project' ? db.getProject(thread.projectId) : null,
  };
}
