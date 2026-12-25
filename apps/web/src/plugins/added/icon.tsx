import type { PluginJson } from '@fairuz/contracts';
import { FileIcon } from '../../components/ui/icons.tsx';
import type { ItemKind } from '../plugin.ts';

type Icon = ItemKind['icon'];

/** The file with the icon of a plugin: its own, or that of the first thing it saves. */
export const mainIcon = ({ icon, items }: PluginJson): string | undefined =>
  icon ?? Object.values(items)[0]?.icon;

/** Only the shape of it is used, in the colour of the words beside it, so nothing in it can run. */
export function iconFrom(svg: string | undefined): Icon {
  if (!svg) return FileIcon;
  const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
  return function PluginIcon({ size = 16, className = '' }) {
    // An empty `svg`, because the styles of the app know icons by that.
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        className={`shrink-0 bg-current ${className}`}
        style={{ mask }}
      />
    );
  };
}
