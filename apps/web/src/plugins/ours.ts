import { OUR_PLUGINS } from '@fairuz/plugins/ours';
import type { PluginCode } from 'fairuz';
import calendar from '../../../../plugins/calendar/plugin.tsx';
import conceptMap from '../../../../plugins/concept-map/plugin.tsx';
import glossary from '../../../../plugins/glossary/plugin.tsx';
import interactive from '../../../../plugins/interactive/plugin.tsx';
import knowFirst from '../../../../plugins/know-first/plugin.tsx';
import studyPlan from '../../../../plugins/study-plan/plugin.tsx';
import whiteboards from '../../../../plugins/whiteboards/plugin.tsx';
import { joined } from './added/join.tsx';
import type { Plugin } from './plugin.ts';

/** Their code is built with the app, and is otherwise like that of any other plugin. */
const CODE: Record<string, PluginCode> = {
  calendar,
  whiteboards,
  interactive,
  glossary,
  'concept-map': conceptMap,
  'know-first': knowFirst,
  'study-plan': studyPlan,
};

const FOLDER = '../../../../plugins/';
const svgs = import.meta.glob<string>('../../../../plugins/*/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The plugins that come with Fairuz, in the order Settings, the sidebar and the menus show them. */
export const OURS: readonly Plugin[] = OUR_PLUGINS.map((json) => {
  const folder = `${FOLDER}${json.id}/`;
  const icons = Object.entries(svgs).flatMap(([path, svg]) =>
    path.startsWith(folder) ? [[path.slice(folder.length), svg]] : [],
  );
  return joined(
    { json, icons: Object.fromEntries(icons) as Record<string, string> },
    CODE[json.id]!,
  );
});
