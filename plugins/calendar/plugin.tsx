import { definePlugin } from 'fairuz';
import { CalendarPage } from './calendar-page';
import { Weeks } from './weeks';

/** Everything that has days: a page for it, and the weeks ahead on Projects Home. */
export default definePlugin({
  page: {
    View: CalendarPage,
    buttons: ['projects', 'days'],
  },
  homeWidget: { picksDay: true, View: Weeks },
});
