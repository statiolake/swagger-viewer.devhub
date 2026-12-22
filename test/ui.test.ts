import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ActiveEditor, ExtensionContext, Json, PageNode } from "@devhub/api";
import { activate, SETTLE_MS, type ToFrame } from "../src/ui/index.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const SPEC = join(FIXTURES, "petstore/openapi.yaml");
const PET = join(FIXTURES, "petstore/schemas/pet.yaml");
const OLD = join(FIXTURES, "swagger2.json");
const WORKSPACE = { id: "w1", label: "w1", folder: FIXTURES, machine: { kind: "local" as const } };

function active(file: string, line = 1): ActiveEditor {
  return {
    workspace: WORKSPACE,
    file,
    languageId: "yaml",
    version: 1,
    selections: [{ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 }],
    mode: "normal",
    settings: {},
  };
}

type Change = { file: string; version: number; changes: [] };

/**
 * The ui part over a fake context: the Editor's buffers are `buffers` over
 * the fixtures' files, `pages.show` opens the page as DevHub would.
 */
function setup() {
  const buffers = new Map<string, string>();
  const reads: string[] = [];
  const notices: string[] = [];
  const told: ToFrame[] = [];
  const rendered: PageNode[][] = [];
  const shown: string[] = [];
  const commands = new Map<string, () => Promise<void>>();
  const titles = new Map<string, string | undefined>();
  let current: ActiveEditor | undefined;
  let onActive: (a: ActiveEditor | undefined) => void = () => undefined;
  let onOpen: (page: object, workspace: typeof WORKSPACE) => void = () => undefined;
  let onChange: (change: Change) => void = () => undefined;
  let onFrame: (message: Json) => void = () => undefined;
  let onClose: () => void = () => undefined;
  const page = {
    render: (tree: PageNode[]) => rendered.push(tree),
    frame: () => ({
      post: (message: Json) => told.push(message as unknown as ToFrame),
      onMessage: (fn: typeof onFrame) => {
        onFrame = fn;
        return { dispose() {} };
      },
    }),
    onDidClose: (fn: () => void) => {
      onClose = fn;
      return { dispose() {} };
    },
    reveal: () => undefined,
  };
  const ctx = {
    workspaces: {
      get: async () => ({
        editor: {
          read: async (file: string) => {
            reads.push(file);
            return { text: buffers.get(file) ?? (await readFile(file, "utf8")), version: 1 };
          },
          onDidChange: (fn: typeof onChange) => {
            onChange = fn;
            return { dispose: () => (onChange = () => undefined) };
          },
        },
      }),
    },
    pages: {
      onOpen: (fn: typeof onOpen) => (onOpen = fn),
      show: async (workspace: string) => {
        shown.push(workspace);
        onOpen(page, WORKSPACE);
      },
    },
    ui: {
      active: () => Promise.resolve(current),
      onDidChangeActive: (fn: typeof onActive) => (onActive = fn),
      notify: (_kind: string, text: string) => notices.push(text),
    },
    commands: {
      register: (id: string, run: () => Promise<void>, options?: { title?: string }) => {
        commands.set(id, run);
        titles.set(id, options?.title);
        return { dispose() {} };
      },
    },
    log: { info: () => undefined, error: () => undefined },
  } as unknown as ExtensionContext;
  activate(ctx);
  const settle = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    buffers,
    reads,
    notices,
    titles,
    told,
    rendered,
    shown,
    last: () => told.at(-1)!,
    setActive: (file: string | undefined) => (current = file === undefined ? undefined : active(file)),
    preview: async () => {
      await commands.get("preview")!();
      await settle();
    },
    openPage: async () => {
      onOpen(page, WORKSPACE);
      await settle();
    },
    switchTo: async (file: string, line = 1) => {
      current = active(file, line);
      onActive(current);
      await settle();
    },
    edit: async (file: string, text: string) => {
      buffers.set(file, text);
      onChange({ file, version: 2, changes: [] });
    },
    frameReady: () => onFrame({ kind: "ready" }),
    say: (kind: string) => onFrame({ kind }),
    close: () => onClose(),
    settle,
  };
}

const titleOf = (message: ToFrame) =>
  message.kind === "spec" ? ((message.spec as { info?: { title?: string } }).info?.title ?? "") : message.message;

describe("Swagger: Preview", () => {
  it("says itself in one line, for the command line's completion and --help", () => {
    const t = setup();
    expect([...t.titles.keys()]).toEqual(["preview"]);
    expect(t.titles.get("preview")).toMatch(/^\S.*プレビューする$/u);
  });

  it("opens the page on the current buffer when it is a document, drawn in the frame", async () => {
    const t = setup();
    t.setActive(SPEC);
    await t.preview();
    expect(t.shown).toEqual(["w1"]);
    expect(t.rendered.at(-1)).toEqual([{ type: "frame", id: "swagger", source: { page: "index.html" } }]);
    expect(t.last()).toMatchObject({ kind: "spec", file: SPEC });
    expect(titleOf(t.last())).toBe("Petstore");
  });

  it("says a file that is not a document, and opens nothing", async () => {
    const t = setup();
    t.setActive(join(FIXTURES, "petstore/schemas/owner.yaml"));
    await t.preview();
    expect(t.shown).toEqual([]);
    expect(t.notices[0]).toMatch(/owner\.yaml は OpenAPI か Swagger の文書ではありません/u);
    t.setActive(undefined);
    await t.preview();
    expect(t.notices[1]).toMatch(/エディタで OpenAPI か Swagger のファイルを開いてください/u);
  });

  it("draws the buffer again as it is edited, saved or not, once the edits settle", async () => {
    const t = setup();
    t.setActive(SPEC);
    await t.preview();
    const before = t.told.length;
    const text = await readFile(SPEC, "utf8");
    await t.edit(SPEC, text.replace("title: Petstore", "title: Pet"));
    await t.edit(SPEC, text.replace("title: Petstore", "title: Pet shop"));
    await t.settle(SETTLE_MS + 250);
    expect(t.told.length).toBe(before + 1);
    expect(titleOf(t.last())).toBe("Pet shop");
    // A file its refs reach is followed too; a file it does not read is not.
    await t.edit(PET, (await readFile(PET, "utf8")).replace("format: int64", "format: int32"));
    await t.settle(SETTLE_MS + 250);
    const pet = (t.last() as any).spec.paths["/pets"].post.requestBody.content["application/json"].schema;
    expect(pet.properties.id.format).toBe("int32");
    const count = t.told.length;
    await t.edit(join(FIXTURES, "elsewhere.yaml"), "x: 1");
    await t.settle(SETTLE_MS + 250);
    expect(t.told.length).toBe(count);
  });

  it("follows the Editor to another document, not its cursor, and leaves it for another file", async () => {
    const t = setup();
    t.setActive(SPEC);
    await t.preview();
    const reads = t.reads.length;
    await t.switchTo(SPEC, 20);
    expect(t.reads.length).toBe(reads);
    await t.switchTo(join(FIXTURES, "main.rs"));
    expect(t.last()).toMatchObject({ file: SPEC });
    await t.switchTo(OLD);
    expect(t.last()).toMatchObject({ kind: "spec", file: OLD });
  });

  it("keeps what it drew while the document cannot be read, saying so, and waits for another", async () => {
    const t = setup();
    t.setActive(SPEC);
    await t.preview();
    expect(t.told.map((one) => one.kind)).toEqual(["waiting", "spec"]);
    await t.edit(SPEC, "name: x\n");
    await t.settle(SETTLE_MS + 250);
    expect(t.last()).toMatchObject({ kind: "spec", file: SPEC });
    expect(titleOf(t.last())).toBe("Petstore");
    expect(JSON.stringify(t.last())).toContain("最後に読めた内容を表示しています");
    await t.switchTo(OLD);
    expect(t.told.slice(-2).map((one) => one.kind)).toEqual(["waiting", "spec"]);
  });

  it("tells a frame that loads again what it showed, and stops following when the page closes", async () => {
    const t = setup();
    t.setActive(SPEC);
    await t.preview();
    const count = t.told.length;
    t.frameReady();
    expect(t.told.length).toBe(count + 1);
    expect(t.last()).toMatchObject({ kind: "spec", file: SPEC });
    t.close();
    await t.edit(SPEC, "openapi: 3.0.0\ninfo: { title: Closed, version: '1' }\npaths: {}\n");
    await t.settle(SETTLE_MS + 250);
    expect(t.told.length).toBe(count + 1);
  });

  it(":Swagger alone opens on the current document, or says how to start", async () => {
    const t = setup();
    t.setActive(join(FIXTURES, "main.rs"));
    await t.openPage();
    expect(t.last()).toMatchObject({ kind: "empty", answer: { post: "preview" } });
    // Its button previews the file the Editor is on by then.
    t.setActive(SPEC);
    t.say("preview");
    await t.settle();
    expect(t.last()).toMatchObject({ kind: "spec", file: SPEC });
    const u = setup();
    u.setActive(OLD);
    await u.openPage();
    expect(u.last()).toMatchObject({ kind: "spec", file: OLD });
  });
});
