import type { PluginItem } from '@fairuz/contracts';
import { useDrawingImageUrlBuilder } from '../../state/use-workbench-data.ts';

/** The picture of an item, for where it is not open. Nothing when there is none. */
export function ItemPicture({ item, className = '' }: { item: PluginItem; className?: string }) {
  const drawingUrl = useDrawingImageUrlBuilder();
  const url = item.imageDrawingId ? drawingUrl(item.imageDrawingId) : null;
  if (!url) return null;
  return (
    <img
      src={url}
      alt={item.title}
      className={`max-w-full rounded object-contain dark:[filter:invert(93%)_hue-rotate(180deg)] ${className}`}
    />
  );
}
