/**
 * Swagger Viewer's `ui` part: a Worker with no Node. An Editor extension
 * (`"editor": true`, for its `:Swagger`): its page is a pane of its own
 * (DevHub's API 5), opened right of the focused pane, which draws Swagger
 * UI in the extension's own frame (`page/`), as the Editor's Markdown
 * preview draws beside a Markdown buffer.
 *
 * - **Swagger: Preview** (`:Swagger preview`) previews the Editor's current
 *   buffer: an OpenAPI 3 or Swagger 2 document opens the page
 *   (`pages.show`); any other file is said and opens nothing. `:Swagger`
 *   alone opens the page (DevHub's), on the current buffer when it is a
 *   document.
 * - **Follows the Editor**: while the page is open, a document the Editor
 *   switches to becomes the one shown; another file leaves the last one.
 *   The Editor's file is `ui.active()`'s, whichever pane the page is in.
 * - **Live**: the buffer's text, saved or not, is drawn again
 *   `SETTLE_MS` after it stops changing (`editor.onDidChange`), as is a
 *   change to a file its `$ref`s reach. Nothing scans the Workspace.
 *
 * The extension starts when the command runs or the page opens (no
 * `activation`).
 */
import type {
  ActiveEditor,
  Disposable,
  ExtensionContext,
  FrameHandle,
  Json,
  Page,
  PartModule,
} from "@devhub/api";
import { loadDocuments } from "../openapi/documents.js";
import { basename } from "../openapi/paths.js";
import { looksLikeSpec } from "../openapi/sniff.js";
import { specOf } from "../openapi/spec.js";

/** A file the viewer looks at when the Editor switches to it: by name only, the content decides. */
export const CANDIDATE = /\.(?:ya?ml|json)$/iu;

/** Changes this close together are drawn once, as the Markdown preview waits. */
export const SETTLE_MS = 150;

/** The page's one region: the frame Swagger UI draws in. */
export const FRAME = "swagger";

/** What the frame is told (`page/app.js`). */
export type ToFrame =
  | {
      readonly kind: "spec";
      readonly file: string;
      readonly spec: Json;
      readonly problems: readonly { readonly file: string; readonly message: string }[];
    }
  /** What stands in the document's place; `answer` is its way on, the message its button posts. */
  | { readonly kind: "waiting"; readonly file?: string; readonly message: string }
  | {
      readonly kind: "empty" | "failure";
      readonly file?: string;
      readonly title: string;
      readonly message: string;
      readonly answer?: { readonly label: string; readonly post: "preview" | "retry" };
    };

/** The Worker's own timers, which the API's ES2022-only types do not name. */
const timers = globalThis as unknown as {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
};

const NONE: ToFrame = {
  kind: "empty",
  title: "プレビューするファイルがありません",
  message: "エディタで OpenAPI か Swagger のファイルを開いてください。",
  answer: { label: "開いているファイルをプレビュー", post: "preview" },
};

const waiting = (file: string): ToFrame => ({
  kind: "waiting",
  file,
  message: `${basename(file)} を読み込み中…`,
});

const NOT_A_SPEC = "先頭に openapi か swagger のキーがありません。";

/** One Workspace's preview. */
interface View {
  readonly workspace: string;
  /** The document shown, a machine path. */
  file: string | undefined;
  /** Every file it was read from, so a change to any of them draws it again. */
  files: Set<string>;
  page: Page | undefined;
  frame: FrameHandle | undefined;
  /** What the frame was last told, told again when the frame (re)loads. */
  last: ToFrame;
  /** The Editor's file last looked at, so a cursor move is not a switch. */
  lastActive: string | undefined;
  timer: number | undefined;
  /** Each load's number: an older load's answer is dropped. */
  generation: number;
  subscriptions: Disposable[];
}

const part: PartModule = {
  activate(ctx: ExtensionContext) {
    const views = new Map<string, View>();
    const viewOf = (workspace: string): View => {
      let view = views.get(workspace);
      if (view === undefined) {
        view = {
          workspace,
          file: undefined,
          files: new Set(),
          page: undefined,
          frame: undefined,
          last: NONE,
          lastActive: undefined,
          timer: undefined,
          generation: 0,
          subscriptions: [],
        };
        views.set(workspace, view);
      }
      return view;
    };
    const editor = async (workspace: string) => (await ctx.workspaces.get(workspace)).editor;
    const read = async (workspace: string, file: string): Promise<string> => (await (await editor(workspace)).read(file)).text;

    const tell = (view: View, message: ToFrame): void => {
      view.last = message;
      view.frame?.post(message as unknown as Json);
    };

    /**
     * What to say of a document that cannot be drawn now. One that was
     * drawn (it is being edited) stays, the reason among its problems, so
     * a half-typed line never takes the page away.
     */
    const unread = (view: View, file: string, failure: Extract<ToFrame, { kind: "empty" | "failure" }>): ToFrame =>
      view.last.kind === "spec" && view.last.file === file
        ? {
            ...view.last,
            problems: [{ file, message: `最後に読めた内容を表示しています。${failure.message}` }],
          }
        : failure;

    /** Reads the view's document (the buffer, saved or not) and every file its refs reach, and draws it. */
    const load = async (view: View): Promise<void> => {
      const file = view.file;
      if (file === undefined || view.page === undefined) return;
      const generation = ++view.generation;
      // Another document's place waits; the same one, edited, stands until it is read.
      if (view.last.file !== file || view.last.kind === "failure") tell(view, waiting(file));
      let message: ToFrame;
      try {
        const docs = await loadDocuments(file, (path) => read(view.workspace, path));
        view.files = new Set([...docs.files.keys(), ...docs.problems.map((problem) => problem.file)]);
        for (const problem of docs.problems)
          if (problem.why !== undefined) ctx.log.info(`${problem.file}: ${problem.why}`);
        const spec = specOf(docs);
        message =
          spec.kind === "spec"
            ? {
                kind: "spec",
                file,
                spec: spec.spec as Json,
                problems: spec.problems.map(({ file, message }) => ({ file, message })),
              }
            : unread(view, file, {
                kind: "failure",
                file,
                title: `${basename(file)} をプレビューできません`,
                message: spec.problems[0]?.message ?? `OpenAPI か Swagger の文書ではありません。${NOT_A_SPEC}`,
                answer: { label: "再試行", post: "retry" },
              });
      } catch (failure) {
        ctx.log.error(`${file} could not be drawn: ${messageOf(failure)}`);
        message = unread(view, file, {
          kind: "failure",
          file,
          title: `${basename(file)} をプレビューできません`,
          message: "文書を読み取れませんでした。書きかけの部分がないか確かめてください。",
          answer: { label: "再試行", post: "retry" },
        });
      }
      if (generation === view.generation) tell(view, message);
    };

    const later = (view: View): void => {
      if (view.timer !== undefined) timers.clearTimeout(view.timer);
      view.timer = timers.setTimeout(() => {
        view.timer = undefined;
        void load(view);
      }, SETTLE_MS);
    };

    /** Whether `file`'s text, saved or not, is an OpenAPI or Swagger document. */
    const isSpec = async (workspace: string, file: string): Promise<boolean> => {
      try {
        return looksLikeSpec(await read(workspace, file));
      } catch {
        return false;
      }
    };

    const preview = async (): Promise<void> => {
      const active = await ctx.ui.active();
      if (active === undefined) {
        ctx.ui.notify("warning", "プレビューするファイルがありません。エディタで OpenAPI か Swagger のファイルを開いてください。");
        return;
      }
      const workspace = active.workspace.id;
      if (!(await isSpec(workspace, active.file))) {
        ctx.ui.notify(
          "warning",
          `${basename(active.file)} は OpenAPI か Swagger の文書ではありません。${NOT_A_SPEC}`,
        );
        return;
      }
      const view = viewOf(workspace);
      view.file = active.file;
      view.lastActive = active.file;
      if (view.page === undefined) await ctx.pages.show(workspace);
      else {
        view.page.reveal();
        await load(view);
      }
    };
    ctx.commands.register("preview", preview, {
      title: "エディタの OpenAPI か Swagger の文書を Swagger UI でプレビューする",
    });

    ctx.pages.onOpen((page, workspace) => {
      const view = viewOf(workspace.id);
      for (const one of view.subscriptions) one.dispose();
      view.page = page;
      page.render([{ type: "frame", id: FRAME, source: { page: "index.html" } }]);
      const frame = page.frame(FRAME);
      view.frame = frame;
      view.subscriptions = [
        // The frame says `ready` each time its document loads: tell it again.
        frame.onMessage((message) => {
          if (!isRecord(message)) return;
          if (message.kind === "ready") frame.post(view.last as unknown as Json);
          else if (message.kind === "preview") void preview();
          else if (message.kind === "retry") void load(view);
        }),
        page.onDidClose(() => {
          if (view.page !== page) return;
          for (const one of view.subscriptions) one.dispose();
          view.subscriptions = [];
          view.page = undefined;
          view.frame = undefined;
          if (view.timer !== undefined) timers.clearTimeout(view.timer);
          view.timer = undefined;
        }),
      ];
      void editor(workspace.id).then(
        (one) => {
          if (view.page !== page) return;
          view.subscriptions.push(
            one.onDidChange((change) => {
              if (view.files.has(change.file)) later(view);
            }),
          );
        },
        (failure: unknown) => ctx.log.error(`the Editor's changes are not followed: ${messageOf(failure)}`),
      );
      void (async () => {
        // `:Swagger` alone: the current buffer, when it is a document.
        if (view.file === undefined) {
          tell(view, { kind: "waiting", message: "エディタのファイルを確認中…" });
          const active = await ctx.ui.active();
          if (active?.workspace.id === workspace.id && (await isSpec(workspace.id, active.file))) {
            view.file = active.file;
            view.lastActive = active.file;
          }
        }
        if (view.file === undefined) tell(view, NONE);
        else await load(view);
      })();
    });

    /**
     * The Editor's current window changed. It is said on every cursor move
     * and mode change too, so only a new file is looked at; a document
     * becomes the one shown, any other file leaves it.
     */
    const fromActive = async (active: ActiveEditor | undefined): Promise<void> => {
      if (active === undefined) return;
      const view = views.get(active.workspace.id);
      if (view?.page === undefined || view.lastActive === active.file) return;
      view.lastActive = active.file;
      if (active.file === view.file || !CANDIDATE.test(active.file)) return;
      if (!(await isSpec(view.workspace, active.file))) return;
      view.file = active.file;
      await load(view);
    };
    ctx.ui.onDidChangeActive((active) => void fromActive(active));
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

export const { activate } = part;
