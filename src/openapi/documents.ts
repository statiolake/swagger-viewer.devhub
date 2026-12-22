/**
 * An OpenAPI document and every file its `$ref`s reach, parsed.
 *
 * - **Parsing**: `yaml` (YAML 1.2, so JSON too), with a line counter, so an
 *   operation knows its line in its file.
 * - **`$ref`**: `file#/json/pointer`, the file relative to the referring
 *   file's directory, the pointer with `~0`/`~1` and percent-escapes (RFC
 *   6901, as JSON Reference uses it). A file is read once. A ref that cannot
 *   be followed is a problem, never a silent gap: `http(s)` refs are not
 *   fetched (the viewer has no network), and a file that cannot be read
 *   says why.
 *
 * Pure but for `read`, which the `ui` part gives (the Editor's buffer of the
 * file, else the file: `editor.read`), so the tests give an in-memory tree.
 */

import { dirname, join, normalize } from "./paths.js";
import { LineCounter, parseDocument, type Document } from "yaml";

export interface Problem {
  readonly file: string;
  /** For the person. */
  readonly message: string;
  /** The program's own words, for the log. */
  readonly why?: string;
}

export interface Parsed {
  readonly value: unknown;
  readonly document: Document;
  readonly lines: LineCounter;
}

export interface Documents {
  /** The document asked for (an absolute path). */
  readonly root: string;
  /** Every file read, by absolute path. */
  readonly files: ReadonlyMap<string, Parsed>;
  readonly problems: readonly Problem[];
}

export type Read = (file: string) => Promise<string>;

/** `file` and every file its refs reach, transitively. */
export async function loadDocuments(root: string, read: Read): Promise<Documents> {
  const files = new Map<string, Parsed>();
  const problems: Problem[] = [];
  const queue = [normalize(root)];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const file = queue.shift()!;
    let text: string;
    try {
      text = await read(file);
    } catch (failure) {
      problems.push({ file, message: "読み込めませんでした。ファイルがワークスペースのフォルダーの中にあるか確かめてください。", why: messageOf(failure) });
      continue;
    }
    const lines = new LineCounter();
    const document = parseDocument(text, { lineCounter: lines, uniqueKeys: false });
    for (const error of document.errors) {
      problems.push({ file, message: `${String(lines.linePos(error.pos[0]).line)} 行目を YAML として読めません。（${error.message.split("\n")[0]!.replace(/ at line \d+, column \d+:?$/u, "")}）` });
    }
    const value: unknown = document.toJS({ maxAliasCount: -1 });
    files.set(file, { value, document, lines });
    for (const ref of refsIn(value)) {
      const target = refFile(file, ref);
      if (target === undefined || seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  return { root: normalize(root), files, problems };
}

/** Every `$ref` string in `value`. */
function refsIn(value: unknown): string[] {
  const out: string[] = [];
  const walk = (one: unknown): void => {
    if (Array.isArray(one)) {
      for (const item of one) walk(item);
    } else if (isObject(one)) {
      for (const [key, item] of Object.entries(one)) {
        if (key === "$ref" && typeof item === "string") out.push(item);
        else walk(item);
      }
    }
  };
  walk(value);
  return out;
}

/** The file a ref names, from `from`; `undefined` for a ref within `from` or a remote one. */
export function refFile(from: string, ref: string): string | undefined {
  const hash = ref.indexOf("#");
  const path = hash < 0 ? ref : ref.slice(0, hash);
  if (path === "" || isRemote(path)) return undefined;
  return path.startsWith("/") ? normalize(path) : normalize(join(dirname(from), decodeURI(path)));
}

function isRemote(path: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/iu.test(path);
}

export type Resolved =
  | { readonly ok: true; readonly file: string; readonly pointer: string; readonly value: unknown }
  /** `unread`: the file it names could not be read, which `Documents.problems` says. */
  | { readonly ok: false; readonly message: string; readonly unread?: true };

/** Where `ref`, written in `from`, leads. */
export function resolveRef(docs: Documents, from: string, ref: string): Resolved {
  const hash = ref.indexOf("#");
  const path = hash < 0 ? ref : ref.slice(0, hash);
  const pointer = hash < 0 ? "" : ref.slice(hash + 1);
  if (isRemote(path)) return { ok: false, message: `${ref} は読み込みません。ネットワーク上のファイルへの参照です。` };
  const file = path === "" ? from : refFile(from, path)!;
  const parsed = docs.files.get(file);
  if (parsed === undefined) {
    const said = docs.problems.find((problem) => problem.file === file);
    return { ok: false, message: `${ref} の参照先 ${file}: ${said?.message ?? "読み込めませんでした。"}`, unread: true };
  }
  let value = parsed.value;
  for (const token of pointerTokens(pointer)) {
    if (Array.isArray(value) && /^\d+$/u.test(token)) value = value[Number(token)];
    else if (isObject(value) && Object.hasOwn(value, token)) value = value[token];
    else return { ok: false, message: `${ref} の参照先がありません。${file} に ${pointer} が見つかりません。` };
  }
  return { ok: true, file, pointer, value };
}

/** RFC 6901 tokens of a pointer (after the `#`), percent-decoded. */
export function pointerTokens(pointer: string): string[] {
  if (pointer === "" || pointer === "/") return pointer === "/" ? [""] : [];
  return decodeURIComponent(pointer)
    .replace(/^\//u, "")
    .split("/")
    .map((token) => token.replace(/~1/gu, "/").replace(/~0/gu, "~"));
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
