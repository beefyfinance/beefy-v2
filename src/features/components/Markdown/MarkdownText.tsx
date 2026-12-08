import { memo, useMemo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import { MarkdownLink } from './MarkdownLink.tsx';

const markdownComponents: Components = {
  a: MarkdownLink,
};

export const MarkdownText = memo(function MarkdownText({
  text,
  className,
  components = markdownComponents,
}: {
  text: string;
  className?: string;
  components?: Components;
}) {
  const allowedElements = useMemo(
    () => ['h1', 'h2', 'h3', 'h4', 'h5', 'p', 'strong', 'em', ...Object.keys(components)],
    [components]
  );

  return (
    <div className={className}>
      <Markdown components={components} allowedElements={allowedElements}>
        {text}
      </Markdown>
    </div>
  );
});
