import type { ResourceKind } from '@fairuz/contracts';
import { BookIcon, FileIcon, GlobeIcon, ImageIcon, SlidesIcon } from './ui/icons.tsx';

const ICONS: Partial<Record<ResourceKind, typeof FileIcon>> = {
  images: ImageIcon,
  epub: BookIcon,
  slides: SlidesIcon,
  web: GlobeIcon,
};

/** What a file in the project is, at a glance. */
export const resourceIcon = (kind: ResourceKind): typeof FileIcon => ICONS[kind] ?? FileIcon;

export function ResourceIcon({
  kind,
  ...props
}: { kind: ResourceKind } & Parameters<typeof FileIcon>[0]) {
  const Icon = resourceIcon(kind);
  return <Icon {...props} />;
}
