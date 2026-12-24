import { Markdown } from 'fairuz';

/** A line that the tutor wrote, which can run another way than those around it. */
export const Line = ({ children }: { children: string }) => (
  <bdi>
    <Markdown inline>{children}</Markdown>
  </bdi>
);
