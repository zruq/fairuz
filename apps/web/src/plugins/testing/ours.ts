import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import { joined } from '../added/join.tsx';

/** For tests that need the words of whiteboards, and none of their code: that wants a real canvas. */
export const whiteboards = joined(
  { json: OUR_PLUGINS.find(({ id }) => id === 'whiteboards')!, icons: {} },
  null,
);
