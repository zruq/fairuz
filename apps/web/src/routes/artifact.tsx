import { createFileRoute } from '@tanstack/react-router';

// The Center Stage draws its tabs itself; this path only names the focused tab.
export const Route = createFileRoute('/artifact')({
  component: () => null,
});
