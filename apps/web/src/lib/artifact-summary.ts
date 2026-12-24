import { i18n } from '@lingui/core';
import { msg, plural } from '@lingui/core/macro';
import type { Artifact } from '@fairuz/contracts';
import { ASSESSMENT_MODE_LABELS, PRIMITIVE_LABELS } from './labels.ts';

/** What a saved item holds, in a few words: "Practice, 5 questions". */
export function summarizeArtifact(artifact: Artifact): string {
  switch (artifact.primitive) {
    case 'assessment': {
      const mode = i18n._(ASSESSMENT_MODE_LABELS[artifact.payload.mode]);
      return i18n._(
        msg({
          comment: 'Quiz mode, then its number of questions, e.g. “Practice, 5 questions”',
          message: plural(
            { questions: artifact.payload.items.length },
            {
              one: `${mode}, # question`,
              other: `${mode}, # questions`,
            },
          ),
        }),
      );
    }
    case 'mistake':
      return i18n._(PRIMITIVE_LABELS.mistake);
  }
}
