import { createFileRoute } from '@tanstack/react-router';

// The project's own page. The Center Stage draws it; this path only says that it is in front.
export const Route = createFileRoute('/overview')({
  component: () => null,
});
