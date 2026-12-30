import type { Place } from './list';

/** What there is to say about a place of a map. */
export const About = ({ place }: { place: Place }) => (
  <>
    <b>
      <bdi>{place.name}</bdi>
    </b>{' '}
    <bdi>{place.about}</bdi>
  </>
);
