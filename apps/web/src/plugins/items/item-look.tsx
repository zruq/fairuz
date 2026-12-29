import type { PluginItem, PluginItemDetail } from '@fairuz/contracts';
import { type ReactNode, Suspense, useMemo } from 'react';
import { Contained } from '../../components/contained.tsx';
import { useItemWithData } from '../../state/plugin-items.ts';
import type { ItemKind } from '../plugin.ts';
import { itemKind } from '../plugins.ts';
import { copyOf, isEmptyItem, itemForPlugin, savedData } from './item-content.ts';

/** An item as its plugin draws it small, with `instead` where the plugin has nothing for that. */
export function ItemLook({ item, instead }: { item: PluginItem; instead: ReactNode }) {
  const kind = itemKind(item);
  return kind?.next?.Look ? <Loaded item={item} kind={kind} instead={instead} /> : instead;
}

function Loaded({ item, kind, instead }: { item: PluginItem; kind: ItemKind; instead: ReactNode }) {
  const { detail, isPending } = useItemWithData(item);
  // It comes in a moment, and something else in its place would only flash.
  if (isPending) return null;
  if (!detail || (detail.item.dataVersion ?? 0) > kind.version) return instead;
  return (
    <Contained pluginId={item.pluginId} resetKey={detail} instead={() => instead}>
      <Suspense>
        <Drawn detail={detail} kind={kind} instead={instead} />
      </Suspense>
    </Contained>
  );
}

function Drawn({
  detail,
  kind,
  instead,
}: {
  detail: PluginItemDetail;
  kind: ItemKind;
  instead: ReactNode;
}) {
  const Look = kind.next!.Look!;
  const data = useMemo(() => {
    const saved = savedData(kind, detail.data, detail.item.dataVersion);
    return isEmptyItem(kind, saved && copyOf(saved)) ? null : copyOf(saved);
  }, [detail, kind]);
  const item = useMemo(() => itemForPlugin(detail.item), [detail]);
  return data ? (
    <span inert className="ov-item-look">
      <Look item={item} data={data} />
    </span>
  ) : (
    instead
  );
}
