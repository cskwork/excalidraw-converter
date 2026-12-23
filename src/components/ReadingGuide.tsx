import type { InputMode } from "@/hooks/useSession";

const TEXT_FORMATS: readonly { code: string; result: string }[] = [
  { code: "A -> B -> C", result: "boxes joined by arrows" },
  { code: "A -> B, C: label", result: "a fan-out with a labelled arrow" },
  { code: "Paid?", result: "a decision diamond" },
  { code: "- item", result: "an outline that branches" },
  { code: "1. item", result: "steps in order" },
  { code: "flowchart TD", result: "Mermaid flowchart, sequence or class diagram" },
];

const NOTES: Record<Exclude<InputMode, "text">, string> = {
  file: "CSV becomes a table, or a graph when it has from/to or manager columns. JSON and XML become linked records. Markdown and HTML become outlines.",
  image: "Finds boxes, ellipses, diamonds and the lines between them in a clear picture of a diagram. Text in the picture isn't read.",
};

/** What the on-device engine understands, next to the input it applies to. */
export function ReadingGuide({ mode }: { mode: InputMode }) {
  if (mode !== "text") return <p className="converter-footnote">{NOTES[mode]}</p>;
  return (
    <details className="converter-guide">
      <summary>What it can read</summary>
      <dl>
        {TEXT_FORMATS.map(({ code, result }) => (
          <div key={code}>
            <dt>{code}</dt>
            <dd>{result}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
