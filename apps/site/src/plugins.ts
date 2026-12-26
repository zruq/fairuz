import calendar from '../../../plugins/calendar/plugin.json';
import calendarIcon from '../../../plugins/calendar/calendar.svg?raw';
import calendarPicture from '../../../plugins/calendar/picture.svg?raw';
import map from '../../../plugins/concept-map/plugin.json';
import mapIcon from '../../../plugins/concept-map/icon.svg?raw';
import mapPicture from '../../../plugins/concept-map/picture.svg?raw';
import glossary from '../../../plugins/glossary/plugin.json';
import glossaryIcon from '../../../plugins/glossary/book.svg?raw';
import glossaryPicture from '../../../plugins/glossary/picture.svg?raw';
import interactive from '../../../plugins/interactive/plugin.json';
import interactiveIcon from '../../../plugins/interactive/slider.svg?raw';
import interactivePicture from '../../../plugins/interactive/picture.svg?raw';
import knowFirst from '../../../plugins/know-first/plugin.json';
import knowFirstIcon from '../../../plugins/know-first/icon.svg?raw';
import knowFirstPicture from '../../../plugins/know-first/picture.svg?raw';
import studyPlan from '../../../plugins/study-plan/plugin.json';
import studyPlanIcon from '../../../plugins/study-plan/icon.svg?raw';
import studyPlanPicture from '../../../plugins/study-plan/picture.svg?raw';
import whiteboards from '../../../plugins/whiteboards/plugin.json';
import whiteboardsIcon from '../../../plugins/whiteboards/pen.svg?raw';
import whiteboardsPicture from '../../../plugins/whiteboards/picture.svg?raw';

/**
 * The plugins that come with Fairuz, with the names, icons and pictures the app has for them. What
 * the site says about each stands in its texts, under the same ids.
 */
type Words = Record<'en' | 'fr' | 'ar', string>;
interface Plugin {
  name: Words;
  about: Words;
  /** What one of the things it saves is called. */
  item?: Words;
  icon: string;
  picture: string;
}

/** What is drawn, without the frame around it. */
const inside = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '');
/** By day only, like the site: some browsers ask the system, and not the page, whether it is dark. */
const byDay = (svg: string) => {
  const drawing = svg.replace(
    /@media \(prefers-color-scheme: dark\) \{(?:[^{}]*\{[^{}]*\})*\s*\}/,
    '',
  );
  // Without brackets, which would end an address in a stylesheet.
  return `data:image/svg+xml,${encodeURIComponent(drawing).replace(/\(/g, '%28').replace(/\)/g, '%29')}`;
};

export const PLUGINS = {
  interactive: {
    name: interactive.name,
    about: interactive.about,
    item: interactive.items.page.name,
    icon: inside(interactiveIcon),
    picture: byDay(interactivePicture),
  },
  whiteboards: {
    name: whiteboards.name,
    about: whiteboards.about,
    item: whiteboards.items.board.name,
    icon: inside(whiteboardsIcon),
    picture: byDay(whiteboardsPicture),
  },
  'concept-map': {
    name: map.name,
    about: map.about,
    item: map.items.map.name,
    icon: inside(mapIcon),
    picture: byDay(mapPicture),
  },
  glossary: {
    name: glossary.name,
    about: glossary.about,
    item: glossary.items.glossary.name,
    icon: inside(glossaryIcon),
    picture: byDay(glossaryPicture),
  },
  'know-first': {
    name: knowFirst.name,
    about: knowFirst.about,
    item: knowFirst.name,
    icon: inside(knowFirstIcon),
    picture: byDay(knowFirstPicture),
  },
  'study-plan': {
    name: studyPlan.name,
    about: studyPlan.about,
    item: studyPlan.items.plan.name,
    icon: inside(studyPlanIcon),
    picture: byDay(studyPlanPicture),
  },
  // It has a page of its own, and saves nothing.
  calendar: {
    name: calendar.name,
    about: calendar.about,
    icon: inside(calendarIcon),
    picture: byDay(calendarPicture),
  },
} satisfies Record<string, Plugin>;
export type PluginId = keyof typeof PLUGINS;

// The page says how many there are, in every language, and shows each. `new-plugin` is the one to copy.
const there = Object.keys(import.meta.glob('../../../plugins/*/plugin.json'))
  .map((path) => path.split('/').at(-2)!)
  .filter((id) => id !== 'new-plugin');
const missing = there.filter((id) => !(id in PLUGINS));
if (missing.length > 0) {
  throw new Error(`Not on the page about plugins, src/plugins.ts: ${missing.join(', ')}`);
}

/** Those that are made up for the page. */
const quote =
  '<path d="M6.75 4.25C4.5 4.75 3.25 6.25 3.25 9v2.5h3.5V8H5M13 4.25C10.75 4.75 9.5 6.25 9.5 9v2.5H13V8h-1.75"/>';
const tea =
  '<path d="M2.75 6.5h8.5v4a3 3 0 0 1-3 3h-2.5a3 3 0 0 1-3-3zM11.25 7.5h1a1.75 1.75 0 0 1 0 3.5h-1M5.5 4.25c0-1 .9-1 .9-2M8.4 4.25c0-1 .9-1 .9-2"/>';
const sun =
  '<circle cx="8" cy="8" r="2.75"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1"/>';
export const MADE_UP = { quote, tea, sun };
