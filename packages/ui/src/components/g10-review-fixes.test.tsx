import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  FileDrop,
  GraphCanvas,
  Table,
  TextField,
  UiProvider,
  en,
  hi,
  type AppVariant,
  type GraphEdge,
  type GraphNode,
  type Language,
} from "../index";
import { shortLabel, visibleLabels } from "./graph-labels";
import { layoutGraph, settledHeight } from "./graph-layout";

afterEach(cleanup);

function ui(node: React.ReactNode, lang: Language = "en", app: AppVariant = "admin") {
  return render(
    <UiProvider lang={lang} app={app}>
      {node}
    </UiProvider>,
  );
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

describe("D6 F1: no node covers another node's hit target", () => {
  test("150 phones round one person at 375px stay 44px apart and the picture is sized from them", () => {
    const nodes = [
      { id: "p0" },
      ...Array.from({ length: 149 }, (_, i) => ({ id: `n${String(i).padStart(3, "0")}` })),
    ];
    const edges = nodes.slice(1).map((n, i) => ({ id: `e${i}`, from: "p0", to: n.id }));
    const positions = layoutGraph(nodes, edges, 375, 9300);
    const pts = [...positions.values()];
    expect(pts).toHaveLength(150);
    let closest = Infinity;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = must(pts[i]);
        const b = must(pts[j]);
        closest = Math.min(closest, Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(44);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(375);
    }
    const height = settledHeight(positions);
    const top = Math.min(...pts.map((p) => p.y));
    // No large blank band above the first node, and nothing drawn below the picture.
    expect(top).toBeLessThan(120);
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThanOrEqual(height);
    expect(height).toBeLessThan(9300);
  });
});

describe("D6 F2 and R2-C-FRONT-codex X11: the list never drops supplied entries", () => {
  const many: GraphNode[] = [
    ...Array.from({ length: 150 }, (_, i): GraphNode => ({
      id: `n${String(i).padStart(3, "0")}`,
      type: "phone",
      label: `90000${String(i).padStart(5, "0")}`,
    })),
    { id: "stub", restricted: true },
  ];
  const links: GraphEdge[] = [
    { id: "e1", from: "n000", to: "n149", kind: "connected" },
    { id: "e2", from: "n000", to: "stub", kind: "restricted" },
  ];

  test("the list shows node 151 and its link; the picture still draws 150", () => {
    ui(<GraphCanvas nodes={many} edges={links} view="list" onSelect={() => {}} />);
    const [nodeTable, linkTable] = screen.getAllByRole("table");
    expect(within(must(nodeTable)).getAllByRole("row")).toHaveLength(1 + 151);
    expect(within(must(linkTable)).getAllByRole("row")).toHaveLength(1 + 2);
    cleanup();
    ui(<GraphCanvas nodes={many} edges={links} view="picture" onSelect={() => {}} />);
    expect(document.querySelectorAll("[data-node]")).toHaveLength(150);
  });

  test("the picture says how many items it left out and where to find them", () => {
    ui(<GraphCanvas nodes={many} edges={links} view="picture" onSelect={() => {}} />);
    expect(
      screen.getByText(
        en["graph.pictureCapped"].replace("{shown}", "150").replace("{total}", "151"),
      ),
    ).toBeTruthy();
  });

  test("the cap message exists in Hindi and the closest-claim is gone", () => {
    expect(hi["graph.pictureCapped"]?.trim()).toBeTruthy();
    expect(en["graph.truncated"]).not.toMatch(/closest/i);
    expect(hi["graph.truncated"]).not.toContain("नज़दीकी");
  });
});

describe("D6 F3: stacked tables keep the sort controls", () => {
  const rows = [{ id: "1", name: "Asha" }];
  test("one sort button per sortable column, and the header cell is marked for the stacked layout", () => {
    ui(
      <Table
        caption="Users"
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { id: "name", header: "Name", sortable: true, cell: (r) => r.name },
          { id: "id", header: "Number", cell: (r) => r.id },
        ]}
        sort={{ columnId: "name", direction: "up" }}
        onSort={() => {}}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const th = must(screen.getByRole("columnheader", { name: /Name/ }));
    expect(th.getAttribute("data-sortable")).toBe("true");
    expect(th.getAttribute("aria-sort")).toBe("ascending");
  });

  test("the stylesheet keeps the sort header on screen below 40em and rings its focus", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/ui.css"), "utf8");
    const narrow = css.slice(
      css.indexOf("@media (max-width: 40em)", css.indexOf(".tx-table__sort")),
    );
    expect(narrow).toMatch(/\.tx-table th\[data-sortable="true"\]/);
    expect(narrow).not.toMatch(/\.tx-table thead\s*\{[^}]*clip-path/);
    expect(css).toMatch(/\.tx-table__sort:focus-visible/);
  });
});

describe("D6 F4: every Open button in the graph list has its own name", () => {
  test("the graph list names the node each Open button opens", () => {
    const nodes: GraphNode[] = [
      { id: "p1", type: "person", label: "Ravi Sharma" },
      { id: "ph1", type: "phone", label: "9000051234" },
      { id: "s1", restricted: true },
    ];
    ui(<GraphCanvas nodes={nodes} edges={[]} view="list" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: "Open Ravi Sharma" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open 9000051234" })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Open ${en["restricted.title"]}` })).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Open" })).toHaveLength(0);
  });

  test("the types refuse onOpenRow without rowName", () => {
    const render1 = () =>
      ui(
        // @ts-expect-error rowName is required whenever onOpenRow is given
        <Table
          caption="Users"
          rows={[{ id: "1" }]}
          rowKey={(r) => r.id}
          columns={[{ id: "id", header: "Id", cell: (r) => r.id }]}
          onOpenRow={() => {}}
        />,
      );
    expect(typeof render1).toBe("function");
  });
});

describe("D6 F5: a long name wraps in the graph list", () => {
  test("a person's name is not set in the no-wrap identifier class, a phone number is", () => {
    const nodes: GraphNode[] = [
      { id: "p1", type: "person", label: "A very long person name that must wrap on a phone" },
      { id: "ph1", type: "phone", label: "9000051234" },
    ];
    ui(<GraphCanvas nodes={nodes} edges={[]} view="list" onSelect={() => {}} />);
    expect(screen.getByText(/A very long person name/).closest(".tx-mono")).toBeNull();
    expect(screen.getByText("9000051234").closest(".tx-mono")).not.toBeNull();
  });

  test("identifiers may wrap at the narrow breakpoint", () => {
    const css = readFileSync(resolve(process.cwd(), "src/components/ui.css"), "utf8");
    const narrow = css.slice(
      css.indexOf("@media (max-width: 40em)", css.indexOf(".tx-table__sort")),
    );
    expect(narrow).toMatch(/\.tx-table \.tx-mono[^}]*overflow-wrap:\s*anywhere/);
  });
});

describe("D6 F6: Hindi graph labels", () => {
  const seg = new Intl.Segmenter("hi", { granularity: "grapheme" });
  const graphemes = (s: string) => [...seg.segment(s)].map((x) => x.segment);

  test("a long Hindi name is cut on a grapheme boundary", () => {
    const label = `${"अ".repeat(17)}ब्दु${"क".repeat(8)}`;
    const cut = shortLabel(label);
    expect(cut.endsWith("…")).toBe(true);
    const kept = cut.slice(0, -1);
    expect(graphemes(label).slice(0, graphemes(kept).length).join("")).toBe(kept);
  });

  test("collision checks use the label the viewer sees", () => {
    const filler: GraphNode[] = Array.from({ length: 29 }, (_, i) => ({
      id: `f${i}`,
      type: "phone",
      label: `1${i}`,
    }));
    const nodes: GraphNode[] = [
      { id: "s", restricted: true },
      { id: "n", type: "phone", label: "9" },
      ...filler,
    ];
    const positions = new Map<string, { x: number; y: number }>([
      ["s", { x: 100, y: 100 }],
      ["n", { x: 218, y: 140 }],
      ...filler.map((f, i): [string, { x: number; y: number }] => [
        f.id,
        { x: 2000 + i * 200, y: 2000 },
      ]),
    ]);
    const english = visibleLabels(nodes, [], positions, undefined);
    expect(english.has("s")).toBe(false);
    const text = (n: GraphNode) =>
      n.restricted === true ? (hi["restricted.title"] ?? "") : n.label;
    const hindi = visibleLabels(nodes, [], positions, undefined, text);
    expect(hindi.has("s")).toBe(true);
  });

  test("the canvas draws the Hindi restricted words", () => {
    ui(
      <GraphCanvas nodes={[{ id: "s", restricted: true }]} edges={[]} onSelect={() => {}} />,
      "hi",
    );
    expect(document.querySelector('[data-node="s"] text')?.textContent).toBe(
      hi["restricted.title"],
    );
  });
});

describe("D6 F7: multiline TextField keeps native disabled and read-only", () => {
  test("disabled and readOnly reach the textarea", () => {
    ui(<TextField label="Reason" multiline disabled readOnly name="reason" value="x" />);
    const area = screen.getByRole("textbox", { name: /Reason/ }) as HTMLTextAreaElement;
    expect(area.disabled).toBe(true);
    expect(area.readOnly).toBe(true);
    expect(area.name).toBe("reason");
  });

  test("placeholder, autoComplete and rows reach the textarea too", () => {
    ui(<TextField label="Reason" multiline placeholder="why" autoComplete="off" rows={6} />);
    const area = screen.getByRole("textbox", { name: /Reason/ }) as HTMLTextAreaElement;
    expect(area.placeholder).toBe("why");
    expect(area.autocomplete).toBe("off");
    expect(area.rows).toBe(6);
  });

  test("a textarea does not accept input-only attributes", () => {
    ui(
      // @ts-expect-error type belongs to the input, not the textarea
      <TextField label="Reason" multiline type="email" />,
    );
    expect(screen.getByRole("textbox", { name: /Reason/ }).tagName).toBe("TEXTAREA");
  });
});

describe("D6 F8: FileDrop lets the same file be chosen again", () => {
  test("the picker is cleared after the file is reported", () => {
    const onFile = vi.fn();
    const { container } = ui(<FileDrop label="Upload" onFile={onFile} />);
    const input = must(container.querySelector('input[type="file"]')) as HTMLInputElement;
    const cleared = vi.fn();
    Object.defineProperty(input, "value", {
      configurable: true,
      get: () => "C:\\fakepath\\cases.csv",
      set: cleared,
    });
    const file = new File(["a"], "cases.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
    expect(cleared).toHaveBeenCalledWith("");
  });
});
