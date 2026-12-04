/**
 * Swagger Viewer's `ui` part: a Worker with no Node, one page per Workspace
 * (a side tab, shown by DevHub only where the Workspace has an OpenAPI file:
 * the manifest's `page.when`).
 *
 * - **Follows the active file**: when the Editor's current file is an
 *   OpenAPI or Swagger document, it becomes the one shown; another file
 *   leaves the last one on screen.
 * - **Live**: the machine part watches every file the document is read from
 *   and says `changed`; the page loads again, keeping the focused row.
 */
import type { ActionItem, ActiveEditor, ExtensionContext, Page, PartModule, WorkspaceInfo } from "@devhub/api";
import { MACHINE, UI, type Loaded } from "../protocol.js";
import { ACTIONS, OVERVIEW, operationOfRow, render, type PageState } from "./page.js";

/** A file the viewer looks at: by name only, the content decides (`not-spec`). */
export const CANDIDATE = /\.(?:ya?ml|json)$/iu;

interface Shown {
  readonly page: Page;
  readonly workspace: WorkspaceInfo;
  state: PageState;
  /** The Editor's file last looked at for this page. */
  lastActive: string | undefined;
}

const part: PartModule = {
  activate(ctx: ExtensionContext) {
    const shown = new Map<string, Shown>();

    const draw = (one: Shown): void => one.page.render(render(one.state));

    const load = async (one: Shown, file: string): Promise<Loaded> => {
      // The machine part's answer is JSON shaped as `Loaded` (`protocol.ts`).
      const loaded = await ctx.part("machine", { workspace: one.workspace.id }).call(MACHINE.load, file);
      return loaded as unknown as Loaded;
    };

    /** Show `file` on `one`'s page if it is a document; say so if `explicit` and it is not. */
    const follow = async (one: Shown, file: string, explicit: boolean): Promise<void> => {
      let loaded: Loaded;
      try {
        loaded = await load(one, file);
      } catch (failure) {
        loaded = { kind: "failed", file, message: failure instanceof Error ? failure.message : String(failure) };
      }
      // Another file than a document leaves the last one on screen.
      if (loaded.kind === "not-spec" && !explicit && one.state.loaded !== undefined) return;
      if (loaded.kind === "not-spec" && explicit)
        ctx.ui.notify("warning", `${file} is not an OpenAPI or Swagger document (no top-level openapi or swagger key).`);
      one.state = { ...one.state, loaded };
      draw(one);
    };

    /**
     * The Editor's current window changed. It is said on every cursor move
     * and mode change too, so only a new file is followed: a save of the
     * shown one comes from the machine part's watch (`changed`).
     */
    const fromActive = (active: ActiveEditor | undefined): void => {
      if (active === undefined) return;
      const one = shown.get(active.workspace.id);
      if (one === undefined || !CANDIDATE.test(active.file) || one.lastActive === active.file) return;
      one.lastActive = active.file;
      void follow(one, active.file, false);
    };

    ctx.pages.onOpen((page, workspace) => {
      const one: Shown = {
        page,
        workspace,
        state: { loaded: undefined, selected: OVERVIEW, folder: workspace.folder },
        lastActive: undefined,
      };
      shown.set(workspace.id, one);
      draw(one);
      page.onAction((name, item) => void act(one, name, item));
      page.onDidClose(() => {
        if (shown.get(workspace.id) === one) shown.delete(workspace.id);
      });
      void ctx.ui.active().then(fromActive);
    });

    ctx.ui.onDidChangeActive(fromActive);

    ctx.handle(UI.changed, async (workspace, file) => {
      const one = typeof workspace === "string" ? shown.get(workspace) : undefined;
      const current = one?.state.loaded;
      if (one === undefined || current?.kind !== "model" || current.model.file !== file) return;
      await follow(one, file, false);
    });

    ctx.commands.register("preview", async () => {
      const active = await ctx.ui.active();
      const one = active === undefined ? undefined : shown.get(active.workspace.id);
      if (active === undefined || one === undefined) {
        ctx.ui.notify("warning", "Show the Swagger page of this Workspace first (the command show_page:statiolake/swagger-viewer.devhub).");
        return;
      }
      await follow(one, active.file, true);
      one.page.reveal();
    });

    const act = async (one: Shown, name: string, item: ActionItem): Promise<void> => {
      const loaded = one.state.loaded;
      if (loaded?.kind !== "model") return;
      const model = loaded.model;
      if (name === "activate" && item.row !== undefined) {
        one.state = { ...one.state, selected: operationOfRow(item.row) };
        draw(one);
        return;
      }
      const editor = async () => (await ctx.workspaces.get(one.workspace.id)).editor;
      if (name === ACTIONS.openFile) {
        await (await editor()).open(model.file, { reveal: true });
        return;
      }
      if (name === ACTIONS.goto && item.row !== undefined) {
        const op = model.operations.find((o) => o.id === operationOfRow(item.row!));
        if (op === undefined) {
          await (await editor()).open(model.file, { reveal: true });
          return;
        }
        await (await editor()).open(op.file, {
          reveal: true,
          ...(op.line === null ? {} : { at: { lineNumber: op.line, column: 1 } }),
        });
      }
    };
  },
};

export const { activate } = part;
