import {
  type AcceptedSetup,
  type SetupChanges,
  type SetupProposal,
  standingProposal,
  type ThreadMessage,
} from '@fairuz/contracts';

export type SetupChoices = Omit<AcceptedSetup, 'projectId' | 'replyId'>;

/** Changes to proposals not accepted yet, by reply: for a look elsewhere, or the same one in the chat. */
const drafts = new Map<string, SetupProposal>();
/** Each proposal as it stood when the tutor last heard what the learner made of it, by reply. */
const heard = new Map<string, SetupProposal>();

export const setupDraft = (replyId: string, proposal: SetupProposal): SetupProposal =>
  drafts.get(replyId) ?? proposal;

export function setSetupDraft(replyId: string, draft: SetupProposal): void {
  drafts.set(replyId, draft);
}

/** The tutor was told of `draft`. What it proposes next has taken that into account. */
export function setSetupHeard(replyId: string, draft: SetupProposal): void {
  heard.set(replyId, draft);
}

/** What the tutor proposed in a reply, as the learner changed it. */
export function setupChoices(replyId: string, proposal: SetupProposal): SetupChoices {
  const { name, purpose, tutorNote, fileTitles, starts } = setupDraft(replyId, proposal);
  return {
    name: name.trim() || proposal.name,
    purpose: purpose.trim(),
    tutorNote: tutorNote.trim(),
    // One that was emptied keeps the title the file has.
    fileTitles: fileTitles.filter(({ title }) => title.trim()),
    starts,
  };
}

/** What the learner changed in a proposal so far, for the tutor. Null when it is as it was made. */
export function setupChanges(replyId: string, proposal: SetupProposal): SetupChanges | null {
  if (!drafts.has(replyId)) return null;
  const { starts: _, ...changes } = setupChoices(replyId, proposal);
  return changes;
}

/**
 * A proposal as it opens for the learner. One about files that came in takes the place of another
 * they can still have been changing: what the tutor had not heard of by then is kept.
 */
export function openSetupDraft(
  replyId: string,
  proposal: SetupProposal,
  messages: readonly ThreadMessage[],
): SetupProposal {
  const draft = drafts.get(replyId);
  if (draft) return draft;
  const at = messages.findIndex(({ id }) => id === replyId);
  const replaced = at > 0 ? standingProposal(messages.slice(0, at)) : null;
  const latest = replaced && drafts.get(replaced.reply.id);
  if (!latest) return proposal;
  const next = withLaterChanges(
    proposal,
    heard.get(replaced.reply.id) ?? replaced.proposal,
    latest,
  );
  if (next !== proposal) drafts.set(replyId, next);
  return next;
}

/** `proposal` with what changed from `before` to `after`. */
function withLaterChanges(
  proposal: SetupProposal,
  before: SetupProposal,
  after: SetupProposal,
): SetupProposal {
  const changed: Partial<SetupProposal> = {};
  for (const field of ['name', 'purpose', 'tutorNote'] as const) {
    if (after[field] !== before[field]) changed[field] = after[field];
  }
  const titleBefore = new Map(before.fileTitles.map((each) => [each.resourceId, each.title]));
  const renamed = after.fileTitles.filter(
    ({ resourceId, title }) => titleBefore.get(resourceId) !== title,
  );
  if (renamed.length > 0) {
    const isRenamed = new Set(renamed.map(({ resourceId }) => resourceId));
    changed.fileTitles = [
      ...proposal.fileTitles.filter(({ resourceId }) => !isRenamed.has(resourceId)),
      ...renamed,
    ];
  }
  return Object.keys(changed).length > 0 ? { ...proposal, ...changed } : proposal;
}
