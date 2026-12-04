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
 *   (missing, or outside the Workspace, where the part's seat belt refuses
 *   it) says why.
 *
 * Pure but for `read`, which the machine part gives (`node:fs`), so the tests
 * give an in-memory tree.
 */

import { dirname, join, normalize } from "node:path/posix";
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Document, type Node } from "yaml";

export interface Problem {
  readonly file: string;
  readonly message: string;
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
      problems.push({ file, message: `cannot be read: ${messageOf(failure)}` });
      continue;
    }
    const lines = new LineCounter();
    const document = parseDocument(text, { lineCounter: lines, uniqueKeys: false });
    for (const error of document.errors) {
      problems.push({ file, message: `line ${String(lines.linePos(error.pos[0]).line)}: ${error.message.split("\n")[0]}` });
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
  | { readonly ok: false; readonly message: string };

/** Where `ref`, written in `from`, leads. */
export function resolveRef(docs: Documents, from: string, ref: string): Resolved {
  const hash = ref.indexOf("#");
  const path = hash < 0 ? ref : ref.slice(0, hash);
  const pointer = hash < 0 ? "" : ref.slice(hash + 1);
  if (isRemote(path)) return { ok: false, message: `${ref}: a remote reference is not fetched` };
  const file = path === "" ? from : refFile(from, path)!;
  const parsed = docs.files.get(file);
  if (parsed === undefined) {
    const said = docs.problems.find((problem) => problem.file === file);
    return { ok: false, message: `${ref}: ${file} ${said?.message ?? "was not read"}` };
  }
  let value = parsed.value;
  for (const token of pointerTokens(pointer)) {
    if (Array.isArray(value) && /^\d+$/u.test(token)) value = value[Number(token)];
    else if (isObject(value) && Object.hasOwn(value, token)) value = value[token];
    else return { ok: false, message: `${ref}: nothing at ${pointer} in ${file}` };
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

/**
 * `value` (found in `file`) with each `$ref` followed: an object that is a
 * ref becomes what it names (its own siblings kept over it, as OpenAPI 3.1
 * allows). A ref to something already being expanded (a cycle) or past
 * `depth` is left as `{ $ref, "x-devhub": "circular" | "deeper" }`; one that
 * cannot be followed as `{ $ref, "x-devhub-unresolved": why }`.
 */
export function dereference(docs: Documents, file: string, value: unknown, depth = 12): unknown {
  const expanding = new Set<string>();
  const walk = (one: unknown, where: string, left: number): unknown => {
    if (Array.isArray(one)) return one.map((item) => walk(item, where, left));
    if (!isObject(one)) return one;
    const ref = one.$ref;
    if (typeof ref === "string") {
      const { $ref: _, ...siblings } = one;
      const target = resolveRef(docs, where, ref);
      if (!target.ok) return { $ref: ref, "x-devhub-unresolved": target.message, ...siblings };
      const key = `${target.file}#${target.pointer}`;
      if (expanding.has(key)) return { $ref: ref, "x-devhub": "circular" };
      if (left <= 0) return { $ref: ref, "x-devhub": "deeper" };
      expanding.add(key);
      const expanded = walk(target.value, target.file, left - 1);
      expanding.delete(key);
      const rest = walk(siblings, where, left) as Record<string, unknown>;
      return isObject(expanded) ? { ...expanded, ...rest } : expanded;
    }
    return Object.fromEntries(Object.entries(one).map(([key, item]) => [key, walk(item, where, left)]));
  };
  return walk(value, file, depth);
}

/** The one-based line of the node at `path` in a parsed file, if it is there. */
export function lineOf(parsed: Parsed, path: readonly (string | number)[]): number | undefined {
  const node = parsed.document.getIn(path, true) as Node | undefined;
  const range = node === undefined || node === null ? undefined : (node as { range?: [number, number, number] }).range;
  if (range === undefined) return undefined;
  // The node is the value; the key's line is the one the person sees.
  const parent = path.length === 0 ? undefined : (parsed.document.getIn(path.slice(0, -1), true) as Node | undefined);
  if (parent !== undefined && isMap(parent)) {
    const pair = parent.items.find((item) => isScalar(item.key) && item.key.value === path[path.length - 1]);
    const keyRange = pair !== undefined && isScalar(pair.key) ? pair.key.range : undefined;
    if (keyRange) return parsed.lines.linePos(keyRange[0]).line;
  }
  if (parent !== undefined && isSeq(parent)) return parsed.lines.linePos(range[0]).line;
  return parsed.lines.linePos(range[0]).line;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
