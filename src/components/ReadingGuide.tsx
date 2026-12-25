"use client";

import type { ReactNode } from "react";
import type { InputMode } from "@/hooks/useSession";
import { useSay } from "./LocaleContext";

type Both = readonly [en: string, ko: string];

const TEXT_FORMATS: readonly { code: Both; result: Both }[] = [
  { code: ["If paid, ship it. If not, …", "결제되면 …. 실패하면 …."], result: ["a decision with a branch for each case", "경우마다 갈라지는 갈림길"] },
  { code: ["A -> B -> C", "A -> B -> C"], result: ["boxes joined by arrows", "화살표로 이은 상자"] },
  { code: ["A -> B, C: label", "A -> B, C: 이름"], result: ["a fan-out with a labelled arrow", "여러 갈래와 화살표 이름"] },
  { code: ["Paid?", "결제됐나?"], result: ["a decision diamond", "물음표로 끝나면 마름모"] },
  { code: ["- item", "- 항목"], result: ["an outline that branches", "가지로 뻗는 목록"] },
  { code: ["1. item", "1. 항목"], result: ["steps in order", "순서대로 잇는 단계"] },
  { code: ["flowchart TD", "flowchart TD"], result: ["Mermaid flowchart, sequence or class diagram", "Mermaid flowchart, sequenceDiagram, classDiagram"] },
];

const FILE_NOTE: Both = [
  "CSV becomes a table, or a graph when it has from/to or manager columns. JSON and XML become linked records. Markdown and HTML become outlines.",
  "CSV는 표가 되고, from/to나 manager 열이 있으면 관계도가 됩니다. JSON과 XML은 이어진 상자로, Markdown과 HTML은 목록 모양으로 그립니다.",
];

/** What the on-device engine understands. `more` closes it with a pointer for everything else. */
export function ReadingGuide({ mode, more }: { mode: InputMode; more?: ReactNode }) {
  const say = useSay();
  if (mode === "file") return <p className="converter-footnote">{say(...FILE_NOTE)} {more}</p>;
  if (mode === "image") return more ? <p className="converter-footnote">{more}</p> : null;
  return (
    <details className="converter-guide">
      <summary>{say("What it can read", "이렇게 적으면 읽습니다")}</summary>
      <dl>
        {TEXT_FORMATS.map(({ code, result }) => (
          <div key={code[0]}>
            <dt>{say(...code)}</dt>
            <dd>{say(...result)}</dd>
          </div>
        ))}
      </dl>
      {more && <p className="converter-footnote mt-2">{more}</p>}
    </details>
  );
}
