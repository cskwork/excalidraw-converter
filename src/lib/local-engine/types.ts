/** Shared vocabulary of the on-device engine: input -> Reading -> Skeleton[]. */

export type NodeShape = "rectangle" | "ellipse" | "diamond";

export interface GraphNode {
  readonly id: string;
  readonly label: string;
  readonly shape: NodeShape;
  readonly fill: string;
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  /** "none" draws a plain connector (a traced line without an arrowhead). */
  readonly heads: "end" | "both" | "none";
}

export interface Graph {
  readonly title: string | null;
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type PlacedNode = GraphNode & Box;

/** What a reader understood from the input, before anything is positioned. */
export type Reading = {
  /** Finishes the sentence "Drew ... from ___". */
  readonly source: string;
  /** Plain-language remarks about anything left out or assumed. */
  readonly notes: readonly string[];
} & (
  | { readonly kind: "graph"; readonly graph: Graph }
  | { readonly kind: "steps"; readonly graph: Graph }
  | { readonly kind: "table"; readonly title: string | null; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: "mermaid"; readonly code: string }
);

/** Element skeletons ready for Excalidraw's `convertToExcalidrawElements`. */
export type Skeleton = Record<string, unknown>;

/** The input cannot become a diagram on this device; the message says what to do instead. */
export class UnreadableInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnreadableInputError";
  }
}

/** Same limit as the API route, so both engines read the same amount. */
export const MAX_TEXT_LENGTH = 100_000;
export const MAX_NODES = 150;
export const MAX_EDGES = 400;

export const FILL = {
  step: "#a5d8ff",
  terminal: "#b2f2bb",
  decision: "#ffec99",
  /** Behind other shapes: a Mermaid subgraph. */
  area: "#f1f3f5",
  /** Hides nothing on white paper, but lets a tap inside the shape select it. */
  paper: "#ffffff",
  /** Fills by depth for trees. */
  depth: ["#ffd8a8", "#a5d8ff", "#b2f2bb", "#eebefa", "#e9ecef"],
} as const;

export function fillForDepth(depth: number): string {
  return FILL.depth[Math.min(depth, FILL.depth.length - 1)];
}
