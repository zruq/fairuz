import type { Markdown as ApiMarkdown } from 'fairuz';
import type { ComponentProps } from 'react';
import { RichInline } from '../../components/rich-inline.tsx';
import { RichMarkdown } from '../../components/rich-markdown.tsx';
import { openFile } from './going.ts';

export function Markdown({
  children,
  className = '',
  inline = false,
}: ComponentProps<typeof ApiMarkdown>) {
  if (inline) return <RichInline text={children} className={className} onPage={openFile} />;
  return (
    <div dir="auto" className={className}>
      <RichMarkdown content={children} showsPictures className="fairuz-prose-inherit" />
    </div>
  );
}
