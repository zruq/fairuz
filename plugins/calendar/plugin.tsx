import { definePlugin } from 'fairuz';
import { lazy } from 'react';
import { Weeks } from './weeks';

/** Everything that has days: a page for it, and the weeks ahead on Projects Home. */
export default definePlugin({
  page: {
    View: lazy(() => import('./calendar-page').then((m) => ({ default: m.CalendarPage }))),
    buttons: ['projects', 'days'],
  },
  homeWidget: { picksDay: true, View: Weeks },
});
