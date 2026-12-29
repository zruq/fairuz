import type { Crop, NormalizedBBox } from '@fairuz/contracts';
import type { RefObject } from 'react';
import { MarginNoteCard, MarginNoteText } from './margin-note-card.tsx';
import { PluginNote } from './plugin-note.tsx';

interface Props {
  crop: Crop;
  bbox: NormalizedBBox;
  lastLine: NormalizedBBox | undefined;
  viewport: RefObject<HTMLElement | null>;
  busy: boolean;
  onToChat: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/** A note of the tutor's in the margin: about its passage, or of an item of a plugin. */
export function TutorNoteCard({ crop, onClose, ...props }: Props) {
  const { marginNote } = crop;
  if (marginNote?.pluginId) {
    const { id: cropId, projectId } = crop;
    return (
      <PluginNote key={cropId} {...{ cropId, projectId, onClose }} note={marginNote} card={props} />
    );
  }
  if (!marginNote) return null;
  return (
    <MarginNoteCard {...props}>
      <MarginNoteText note={marginNote} />
    </MarginNoteCard>
  );
}
