import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";

import type { Strength } from "./strength";

export const GRAPH_NODE_TYPES = ["person", "phone", "bank", "vehicle", "org"] as const;
export type GraphNodeType = (typeof GRAPH_NODE_TYPES)[number];

export type GraphLinkState = "auto" | "suggested" | "confirmed";

/** An entity the viewer may see. */
export interface GraphEntityNode {
  id: string;
  type: GraphNodeType;
  label: string;
  restricted?: false;
}

/**
 * A hidden link's far end. It carries no type, label or any case data
 * (DESIGN_RULES section 10); the canvas draws only the words "Another police area".
 */
export interface GraphStubNode {
  id: string;
  restricted: true;
}

export type GraphNode = GraphEntityNode | GraphStubNode;

/** Same entity seen in two places. Only strong and possible exist (section 8). */
export interface GraphSameAsEdge {
  id: string;
  from: string;
  to: string;
  kind: "same_as";
  strength: Strength;
  state: GraphLinkState;
}

/** A person and their phone, account or vehicle: a relation, not a match, so no strength. */
export interface GraphConnectedEdge {
  id: string;
  from: string;
  to: string;
  kind: "connected";
}

/** A link whose far end is in another police area. No strength, no state. */
export interface GraphRestrictedEdge {
  id: string;
  from: string;
  to: string;
  kind: "restricted";
}

export type GraphEdge = GraphSameAsEdge | GraphConnectedEdge | GraphRestrictedEdge;

export interface GraphPoint {
  x: number;
  y: number;
}

/** Fixed number of simulation steps: the picture is a pure function of the input. */
export const LAYOUT_TICKS = 300;
export const LAYOUT_MARGIN = 56;

/** Small seeded generator (mulberry32) so the layout never depends on Math.random. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimNode extends SimulationNodeDatum {
  id: string;
}

/**
 * Runs the force simulation to completion before anything is drawn, so nothing
 * moves on screen (DESIGN_RULES section 12: no physics bounce). Input order does not matter.
 */
export function layoutGraph(
  nodes: readonly { id: string }[],
  edges: readonly { id: string; from: string; to: string }[],
  width: number,
  height: number,
  /** Half the width of a node's label, so the label box never crosses the left or right edge. */
  halfLabelWidth: (id: string) => number = () => 0,
): Map<string, GraphPoint> {
  const simNodes: SimNode[] = nodes.map((n) => ({ id: n.id })).sort((a, b) => cmp(a.id, b.id));
  const known = new Set(simNodes.map((n) => n.id));
  const links: SimulationLinkDatum<SimNode>[] = edges
    .filter((e) => known.has(e.from) && known.has(e.to))
    .map((e) => ({ id: e.id, source: e.from, target: e.to }))
    .sort((a, b) => cmp(a.id, b.id))
    .map(({ source, target }) => ({ source, target }));

  // On a phone the picture grows downward instead of sideways, so labels stay apart.
  const narrow = width < 600;
  // Above 30 nodes the shapes sit closer; labels are thinned by graph-labels instead.
  const dense = nodes.length > 30;
  const margins = new Map(
    simNodes.map((n) => [
      n.id,
      Math.min(Math.max(LAYOUT_MARGIN, halfLabelWidth(n.id) + 4), width / 2),
    ]),
  );
  const marginOf = (id: string) => margins.get(id) ?? LAYOUT_MARGIN;
  /** Walls are part of the simulation, so collisions are resolved against them and not after them. */
  const keepInside = () => {
    for (const n of simNodes) {
      const mx = marginOf(n.id);
      n.x = clamp(n.x ?? width / 2, mx, width - mx);
      n.y = clamp(n.y ?? height / 2, LAYOUT_MARGIN, height - LAYOUT_MARGIN);
    }
  };
  const sim = forceSimulation(simNodes)
    .randomSource(seeded(20260101))
    .force(
      "link",
      forceLink<SimNode, SimulationLinkDatum<SimNode>>(links)
        .id((n) => n.id)
        .distance(dense ? 90 : narrow ? 140 : 170)
        .strength(0.7),
    )
    .force("charge", forceManyBody().strength(dense ? -120 : -1400))
    .force("collide", forceCollide(dense ? 42 : 72))
    .force("center", forceCenter(width / 2, height / 2))
    .force("x", forceX(width / 2).strength(narrow ? 0.12 : dense ? 0.08 : 0.04))
    .force("y", forceY(height / 2).strength(narrow ? 0.01 : 0.06))
    .force("bounds", keepInside)
    .stop();
  sim.tick(LAYOUT_TICKS);
  keepInside();

  const out = new Map<string, GraphPoint>(
    simNodes.map((n) => [n.id, { x: n.x ?? width / 2, y: n.y ?? height / 2 }]),
  );
  if (dense) {
    separate(simNodes, out, marginOf, width, height);
  }
  if (dense || narrow) fitTop(out);
  return out;
}

/** Closest two node centres may sit (in the larger of the two axes): a 44px target plus a gap. */
export const MIN_CENTRE_GAP = 60;

/**
 * Last pass for crowded pictures: push any two nodes that are still too close apart along their
 * larger axis, inside the walls, until every node has a hit target of its own. Order is by id, so
 * the result is the same on every run.
 */
function separate(
  order: readonly { id: string }[],
  pts: Map<string, GraphPoint>,
  marginOf: (id: string) => number,
  width: number,
  height: number,
): void {
  const list = order.map((n) => ({ id: n.id, p: pts.get(n.id) as GraphPoint }));
  for (let pass = 0; pass < 400; pass++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!a || !b) continue;
        const dx = b.p.x - a.p.x;
        const dy = b.p.y - a.p.y;
        if (Math.abs(dx) >= MIN_CENTRE_GAP || Math.abs(dy) >= MIN_CENTRE_GAP) continue;
        moved = true;
        if (Math.abs(dx) >= Math.abs(dy)) {
          const push = (MIN_CENTRE_GAP - Math.abs(dx)) / 2 + 0.5;
          const dir = dx < 0 ? -1 : 1;
          a.p.x = clamp(a.p.x - dir * push, marginOf(a.id), width - marginOf(a.id));
          b.p.x = clamp(b.p.x + dir * push, marginOf(b.id), width - marginOf(b.id));
          // A wall can stop the sideways push: then the pair separates vertically instead.
          if (Math.abs(b.p.x - a.p.x) >= MIN_CENTRE_GAP) continue;
        }
        const dir = b.p.y - a.p.y < 0 ? -1 : 1;
        const push = (MIN_CENTRE_GAP - Math.abs(b.p.y - a.p.y)) / 2 + 0.5;
        a.p.y = clamp(a.p.y - dir * push, LAYOUT_MARGIN, height - LAYOUT_MARGIN);
        b.p.y = clamp(b.p.y + dir * push, LAYOUT_MARGIN, height - LAYOUT_MARGIN);
      }
    }
    if (!moved) return;
  }
}

/** Slides the whole picture up so the first node sits at the margin: no blank band above it. */
function fitTop(pts: Map<string, GraphPoint>): void {
  let top = Infinity;
  for (const p of pts.values()) top = Math.min(top, p.y);
  if (!Number.isFinite(top)) return;
  const shift = top - LAYOUT_MARGIN;
  for (const p of pts.values()) p.y -= shift;
}

/** Height of the picture that holds these positions: the lowest node plus the bottom margin. */
export function settledHeight(pts: ReadonlyMap<string, GraphPoint>): number {
  let bottom = 0;
  for (const p of pts.values()) bottom = Math.max(bottom, p.y);
  return Math.ceil(bottom + LAYOUT_MARGIN);
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}
