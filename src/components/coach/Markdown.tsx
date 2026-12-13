import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/** react-markdown passes the hast `node`; it must not reach the DOM. */
function omitNode<P extends { node?: unknown }>(props: P): Omit<P, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

const components: Components = {
  p: (props) => <p {...omitNode(props)} className="my-2 first:mt-0 last:mb-0" />,
  strong: (props) => <strong {...omitNode(props)} className="font-semibold text-ink" />,
  em: (props) => <em {...omitNode(props)} className="italic" />,
  del: (props) => <del {...omitNode(props)} className="text-muted" />,
  // Headings are scaled down: in a chat bubble they read as small bold lines.
  h1: (props) => <p {...omitNode(props)} className="mt-3 mb-1 font-semibold text-ink first:mt-0" />,
  h2: (props) => <p {...omitNode(props)} className="mt-3 mb-1 font-semibold text-ink first:mt-0" />,
  h3: (props) => <p {...omitNode(props)} className="mt-3 mb-1 font-semibold text-ink first:mt-0" />,
  h4: (props) => <p {...omitNode(props)} className="mt-2 mb-1 font-medium text-ink first:mt-0" />,
  h5: (props) => <p {...omitNode(props)} className="mt-2 mb-1 font-medium text-ink first:mt-0" />,
  h6: (props) => <p {...omitNode(props)} className="mt-2 mb-1 font-medium text-ink first:mt-0" />,
  ul: (props) => <ul {...omitNode(props)} className="my-2 list-disc space-y-1 pl-5 marker:text-muted first:mt-0 last:mb-0" />,
  ol: (props) => <ol {...omitNode(props)} className="my-2 list-decimal space-y-1 pl-5 marker:text-muted first:mt-0 last:mb-0" />,
  li: (props) => <li {...omitNode(props)} className="pl-0.5 [&>ol]:my-1 [&>ul]:my-1" />,
  a: (props) => (
    <a
      {...omitNode(props)}
      className="text-accent underline underline-offset-2 hover:text-accent-soft"
      target="_blank"
      rel="noopener noreferrer"
    />
  ),
  blockquote: (props) => <blockquote {...omitNode(props)} className="my-2 border-l-2 border-line-strong pl-3 text-ink-2" />,
  hr: () => <hr className="my-3 border-line-strong" />,
  code: ({ className, ...props }) => (
    <code {...omitNode(props)} className={`rounded-md bg-canvas/60 px-1 py-0.5 font-mono text-[0.9em] text-ink ${className ?? ""}`} />
  ),
  pre: (props) => (
    <pre
      {...omitNode(props)}
      className="relative my-2 overflow-x-auto rounded-control bg-canvas/60 p-3 text-sm [&>code]:bg-transparent [&>code]:p-0"
    />
  ),
  table: (props) => (
    <div className="relative my-2 overflow-x-auto">
      <table {...omitNode(props)} className="w-max min-w-full border-collapse text-sm" />
    </div>
  ),
  th: (props) => <th {...omitNode(props)} className="border-b border-line-strong px-2 py-1.5 text-left font-semibold text-ink" />,
  td: (props) => <td {...omitNode(props)} className="border-b border-line-strong/60 px-2 py-1 align-top" />,
  img: () => null,
};

/**
 * Renders coach replies as Markdown, styled for the dark chat bubble.
 * Raw HTML is never rendered (no rehype-raw) and react-markdown's default
 * URL transform drops unsafe protocols such as `javascript:`. Images are not
 * rendered, so a reply can never load remote content.
 */
export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
