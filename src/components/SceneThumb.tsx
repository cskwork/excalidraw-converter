import type { SceneElement } from "@/lib/session-store";

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function points(el: SceneElement): string {
  if (!Array.isArray(el.points)) return "";
  return el.points.map((p) => (Array.isArray(p) ? `${num(el.x) + num(p[0])},${num(el.y) + num(p[1])}` : "")).join(" ");
}

/** A small outline of a canvas: shapes and lines only, no text. */
export function SceneThumb({ elements }: { elements: readonly SceneElement[] }) {
  const boxes = elements.map((el) => ({ x: num(el.x), y: num(el.y), w: num(el.width), h: num(el.height) }));
  const left = boxes.reduce((min, b) => Math.min(min, b.x), Infinity);
  const top = boxes.reduce((min, b) => Math.min(min, b.y), Infinity);
  const width = boxes.reduce((max, b) => Math.max(max, b.x + b.w), -Infinity) - left;
  const height = boxes.reduce((max, b) => Math.max(max, b.y + b.h), -Infinity) - top;
  return (
    <svg className="converter-thumb" viewBox={`${left} ${top} ${Math.max(1, width)} ${Math.max(1, height)}`} aria-hidden>
      {elements.map((el, index) => {
        const { x, y, w, h } = boxes[index];
        const fill = typeof el.backgroundColor === "string" ? el.backgroundColor : "transparent";
        const shape = { fill, stroke: "#1e1e1e", strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" } as const;
        if (el.type === "rectangle") return <rect key={index} x={x} y={y} width={w} height={h} rx={8} {...shape} />;
        if (el.type === "ellipse") return <ellipse key={index} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...shape} />;
        if (el.type === "diamond") {
          return <path key={index} d={`M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`} {...shape} />;
        }
        if (el.type === "text") return null;
        return <polyline key={index} points={points(el)} {...shape} fill="none" />;
      })}
    </svg>
  );
}
