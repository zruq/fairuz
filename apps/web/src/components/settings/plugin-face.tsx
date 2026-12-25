import type { AddedPlugin } from '@fairuz/contracts';
import { useLingui } from '@lingui/react/macro';
import { type ComponentType, useState } from 'react';
import { useThemeStore } from '../../lib/theme.ts';
import { iconFrom, mainIcon } from '../../plugins/added/icon.tsx';
import { textIn } from '../../plugins/added/words.ts';
import type { Plugin } from '../../plugins/plugin.ts';
import { FileIcon } from '../ui/icons.tsx';

/** How a plugin shows itself in Settings, whoever made it. */
export interface PluginFace {
  id: string;
  name: string;
  about?: string;
  /** The source of an SVG. */
  picture?: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
}

/** Of one from outside, as its folder is now. With no `plugin.json` there is only its name. */
export function faceOf({ id, json, icons }: AddedPlugin): PluginFace {
  if (!json) return { id, name: id, Icon: FileIcon };
  const { name, about, picture } = json;
  return {
    id,
    name: textIn(name),
    about: about && textIn(about),
    picture: picture && icons[picture],
    Icon: iconFrom(icons[mainIcon(json) ?? '']),
  };
}

export function useFaceOfOurs(): (plugin: Plugin) => PluginFace {
  const { t } = useLingui();
  return ({ id, name, about, picture, icon = FileIcon }) => ({
    id,
    name: t(name),
    about: about && t(about),
    picture,
    Icon: icon,
  });
}

/**
 * Its picture, or its icon where it has none that can be drawn. In an `<img>` nothing in the picture
 * runs or loads, so it can be shown before anybody said yes to the plugin. Fainter while that is off.
 */
export function PluginPicture({
  face: { picture, Icon },
  isFaint,
  className = 'rounded-sheet',
}: {
  face: PluginFace;
  isFaint: boolean;
  /** Its corners, unless what it is in has them. */
  className?: string;
}) {
  const theme = useThemeStore((s) => s.resolved);
  const [bad, setBad] = useState<string>();
  const shown = picture === bad ? undefined : picture;
  return (
    <div
      className={`relative aspect-16/10 w-full shrink-0 overflow-hidden transition-opacity ${className} ${isFaint ? 'opacity-40' : ''}`}
    >
      {/* Inside the edge, where it would shine through at the corners of a dark picture. */}
      {shown ? <span className={`absolute inset-px bg-picture ${className}`} /> : null}
      {shown ? (
        <img
          // Chrome keeps what it drew for the other theme.
          key={theme}
          src={`data:image/svg+xml,${encodeURIComponent(shown)}`}
          alt=""
          draggable={false}
          onError={() => setBad(shown)}
          // `prefers-color-scheme` in the picture goes by this.
          style={{ colorScheme: theme }}
          className="relative block size-full object-cover"
        />
      ) : (
        <div className="flex size-full items-center justify-center bg-tint text-stone-600">
          <Icon size={32} />
        </div>
      )}
    </div>
  );
}
