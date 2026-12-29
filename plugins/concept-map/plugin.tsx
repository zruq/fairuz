import { definePlugin } from 'fairuz';
import { MapLook } from './look';
import { carryOver, type ConceptMap, mapIn, mapMarkdown, topicOf } from './map';
import { MapView } from './map-view';
import { showOnMap } from './show';
import { makeMap, updateMap } from './tools';

/**
 * Maps: the ideas of a text, or its people, drawn in the order of the book with how they
 * connect. The tutor makes them, keeps them up to date and goes through them with the learner.
 */
export default definePlugin({
  items: {
    map: {
      version: 1,
      View: MapView,
      toMarkdown: mapMarkdown,
      // So that quizzes, mistakes and chats call them the same, and what was done on them is found.
      topicsOf: (map: ConceptMap) => mapIn(map).ideas.map(topicOf),
      isEmpty: (map: ConceptMap) => mapIn(map).ideas.length === 0,
      hasCover: true,
      carryOver,
      next: { Look: MapLook },
    },
  },
  tools: {
    concept_map_make: makeMap,
    concept_map_update: updateMap,
    concept_map_show: showOnMap,
  },
});
