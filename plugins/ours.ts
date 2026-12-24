import { type PluginJson, PluginJsonSchema } from '@fairuz/contracts';
import calendar from './calendar/plugin.json' with { type: 'json' };
import conceptMap from './concept-map/plugin.json' with { type: 'json' };
import glossary from './glossary/plugin.json' with { type: 'json' };
import interactive from './interactive/plugin.json' with { type: 'json' };
import knowFirst from './know-first/plugin.json' with { type: 'json' };
import studyPlan from './study-plan/plugin.json' with { type: 'json' };
import whiteboards from './whiteboards/plugin.json' with { type: 'json' };

/**
 * The plugins that come with Fairuz, in the order Settings has them. They are built with the
 * app, and are otherwise like any other. `new-plugin` beside them is the one to start from.
 *
 * A new one of ours has an id that begins with `fairuz-` or is in `KEPT_IDS` (`plugin-folder.ts` in the
 * server). With any other, it takes the place and the items of one that somebody made by that name.
 */
export const OUR_PLUGINS: readonly PluginJson[] = [
  calendar,
  whiteboards,
  interactive,
  glossary,
  conceptMap,
  knowFirst,
  studyPlan,
].map((json) => PluginJsonSchema.parse(json));
