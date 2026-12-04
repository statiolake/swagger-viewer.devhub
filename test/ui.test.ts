import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ActiveEditor, ExtensionContext, Json, PageNode } from "@devhub/api";
import { load } from "../src/machine/index.js";
import { activate } from "../src/ui/index.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const SPEC = join(FIXTURES, "petstore/openapi.yaml");
const WORKSPACE = { id: "w1", label: "w1", folder: FIXTURES, machine: { kind: "local" as const } };

function active(file: string, line = 1): ActiveEditor {
  return {
    workspace: WORKSPACE,
    file,
    languageId: "yaml",
    version: 1,
    selections: [{ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 }],
    mode: "normal",
  };
}

/** The ui part over a fake context: the machine part is `load` on the fixtures. */
function setup() {
  const loads: string[] = [];
  const rendered: PageNode[][] = [];
  const handlers = new Map<string, (...args: Json[]) => unknown>();
  let onActive: (a: ActiveEditor | undefined) => void = () => undefined;
  let onAction: (name: string, item: object) => void = () => undefined;
  let onOpen: (page: object, workspace: typeof WORKSPACE) => void = () => undefined;
  const ctx = {
    part: () => ({
      call: async (_method: string, file: string) => {
        loads.push(file);
        return (await load(file, (p) => readFile(p, "utf8"))).loaded;
      },
    }),
    handle: (method: string, fn: (...args: Json[]) => unknown) => handlers.set(method, fn),
    pages: { onOpen: (fn: typeof onOpen) => (onOpen = fn) },
    ui: {
      active: () => Promise.resolve(undefined),
      onDidChangeActive: (fn: typeof onActive) => (onActive = fn),
      notify: () => undefined,
    },
    commands: { register: () => ({ dispose() {} }) },
  } as unknown as ExtensionContext;
  activate(ctx);
  onOpen(
    {
      render: (tree: PageNode[]) => rendered.push(tree),
      onAction: (fn: typeof onAction) => (onAction = fn),
      onDidClose: () => ({ dispose() {} }),
    },
    WORKSPACE,
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
  return {
    loads,
    last: () => rendered.at(-1)!,
    handlers,
    active: async (a: ActiveEditor) => {
      onActive(a);
      await settle();
    },
    action: async (name: string, item: object) => {
      onAction(name, item);
      await settle();
    },
    settle,
  };
}

describe("the ui part", () => {
  it("follows the Editor's file, not its cursor", async () => {
    const t = setup();
    await t.settle();
    expect(t.last()[0]).toMatchObject({ type: "empty", id: "none" });
    await t.active(active(SPEC, 1));
    await t.active(active(SPEC, 20));
    await t.active(active(SPEC, 30));
    expect(t.loads).toEqual([SPEC]);
    expect(t.last()[0]).toMatchObject({ type: "toolbar" });
  });

  it("leaves the shown document for a file that is not one, and ignores a file not yaml or json", async () => {
    const t = setup();
    await t.active(active(SPEC));
    await t.active(active(join(FIXTURES, "petstore/schemas/pet.yaml")));
    await t.active(active(join(FIXTURES, "main.rs")));
    expect(t.loads).toEqual([SPEC, join(FIXTURES, "petstore/schemas/pet.yaml")]);
    expect(t.last()[0]).toMatchObject({ type: "toolbar" });
  });

  it("reloads the shown document when the machine part says it changed, keeping the chosen operation", async () => {
    const t = setup();
    await t.active(active(SPEC));
    await t.action("activate", { node: "operations", row: "POST /pets" });
    expect((t.last()[2] as any).panes[0].focus).toBe("POST /pets");
    await t.handlers.get("changed")!("w1", SPEC);
    await t.settle();
    expect(t.loads).toEqual([SPEC, SPEC]);
    expect((t.last()[2] as any).panes[0].focus).toBe("POST /pets");
    // Another file's change is not this page's.
    await t.handlers.get("changed")!("w1", "/elsewhere.yaml");
    expect(t.loads).toHaveLength(2);
  });
});
