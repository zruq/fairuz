import { manifestOf } from '@fairuz/contracts';
import { OUR_PLUGINS } from '@fairuz/plugins/ours';

/** For tests: the plugins that come with Fairuz, and the item one of them has. */
export const OUR_MANIFESTS = OUR_PLUGINS.map(manifestOf);
export const WHITEBOARD_ITEM = { pluginId: 'whiteboards', kind: 'board' } as const;
