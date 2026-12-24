import type { NodeViewRenderer } from '@tiptap/react';
import { isOnLink } from '../../../lib/text-link.ts';

/** Leaves what happens on a link to the link, as Tiptap leaves it to a button. */
export function withLinks(render: NodeViewRenderer): NodeViewRenderer {
  return (props) => {
    const view = render(props);
    const stopEvent = view.stopEvent?.bind(view);
    view.stopEvent = (event) => isOnLink(event) || (stopEvent?.(event) ?? false);
    return view;
  };
}
