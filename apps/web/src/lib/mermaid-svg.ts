let isReady = false;

/** Those drawn last, by their source: a chat that is opened again has them at once. */
const drawn = new Map<string, { id: string; svg: string }>();
const MOST_KEPT = 100;

/** A diagram that was drawn before, with `id` in the place of the name it had: its styles go by that. */
export function drawnMermaid(id: string, source: string): string | null {
  const known = drawn.get(source);
  return known ? known.svg.replaceAll(known.id, id) : null;
}

/** A Mermaid diagram as SVG. A picture from the web that one names stays out: see `index.html`. */
export async function mermaidSvg(id: string, source: string): Promise<string> {
  const known = drawnMermaid(id, source);
  if (known !== null) return known;
  const { default: mermaid } = await import('mermaid');
  if (!isReady) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });
    isReady = true;
  }
  const { svg } = await mermaid.render(id, source);
  drawn.set(source, { id, svg });
  const [oldest] = drawn.keys();
  if (drawn.size > MOST_KEPT && oldest !== undefined) drawn.delete(oldest);
  return svg;
}
