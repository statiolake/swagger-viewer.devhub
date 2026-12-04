import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "../src/machine/index.js";
import { OVERVIEW, operationOfRow, render, schemaText } from "../src/ui/page.js";

const FIXTURES = join(import.meta.dirname, "fixtures");

async function petstore() {
  const { loaded } = await load(join(FIXTURES, "petstore/openapi.yaml"), (p) => readFile(p, "utf8"));
  return loaded;
}

describe("the page", () => {
  it("asks for a document before there is one", () => {
    const [only] = render({ loaded: undefined, selected: OVERVIEW, folder: "/w" });
    expect(only).toMatchObject({ type: "empty" });
  });

  it("says a file that is not a document, and one that failed, by its path in the Workspace", () => {
    expect(render({ loaded: { kind: "not-spec", file: "/w/a.yaml" }, selected: OVERVIEW, folder: "/w" })[0]).toEqual({
      type: "empty",
      id: "not-spec",
      message: "a.yaml has no top-level openapi or swagger key.",
    });
  });

  it("lists operations by tag beside the overview, and shows an operation's detail and schemas", async () => {
    const loaded = await petstore();
    const regions = render({ loaded, selected: OVERVIEW, folder: FIXTURES });
    expect(regions.map((r) => r.type)).toEqual(["toolbar", "text", "split"]);
    const main = regions[2] as any;
    const list = main.panes[0];
    expect(list.sections.map((s: any) => [s.title, s.rows.map((r: any) => r.label)])).toEqual([
      ["Petstore", ["Overview"]],
      ["pets", ["GET /pets", "POST /pets"]],
      ["default", ["GET /pets/{petId}"]],
    ]);
    expect(list.actions).toEqual([{ name: "goto", label: "Open in the Editor at this operation", key: "gd" }]);
    expect(main.panes[1].type).toBe("markdown");
    expect(main.panes[1].text).toContain("https://petstore.example.com/v1");

    const op = render({ loaded, selected: "GET /pets", folder: FIXTURES })[2] as any;
    const detail = op.panes[1];
    expect(detail.type).toBe("split");
    expect(detail.panes[0].text).toContain("| `limit` | query | integer (int32) | no | How many \\| at most |");
    expect(detail.panes[1]).toMatchObject({ type: "codeView", language: "yaml" });
    expect(detail.panes[1].source.text.startsWith("# 200 (application/json)\n")).toBe(true);
  });

  it("keeps the overview for a row no longer there, and maps a repeated row to its operation", async () => {
    const loaded = await petstore();
    const regions = render({ loaded, selected: "DELETE /gone", folder: FIXTURES });
    expect((regions[2] as any).panes[0].focus).toBe(OVERVIEW);
    expect(operationOfRow("users\u0000GET /x")).toBe("GET /x");
    if (loaded.kind !== "model") throw new Error("model");
    expect(schemaText(loaded.model.operations[1]!)).toMatch(/^# request body \(application\/json\)\n/u);
  });
});
