let isReady = false;

/** A Mermaid diagram as SVG. A picture from the web that one names stays out: see `index.html`. */
export async function mermaidSvg(id: string, source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  if (!isReady) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral' });
    isReady = true;
  }
  const { svg } = await mermaid.render(id, source);
  return svg;
}
