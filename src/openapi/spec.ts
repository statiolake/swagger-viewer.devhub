/**
 * The document Swagger UI is given: the Editor's OpenAPI document with every
 * `$ref` to another file brought in, since Swagger UI draws in a frame with
 * no network and no files (DevHub's frame CSP: `connect-src` its own
 * origin). A ref within the document (`#/components/schemas/Pet`) is left
 * for Swagger UI, which resolves it and names the schema; a ref into
 * another file is replaced by what it names, and so is every ref inside
 * that, its own `#/…` being that file's. What cannot be followed (a remote
 * ref, a file that cannot be read, nothing at the pointer, a cycle across
 * files) is an object that says so in its `description`, never a ref
 * Swagger UI would try to fetch.
 */
import { isObject, resolveRef, type Documents, type Problem } from "./documents.js";

export type Spec =
  | { readonly kind: "spec"; readonly spec: Record<string, unknown>; readonly problems: readonly Problem[] }
  /** The file has no top-level `openapi` or `swagger`, or no version there that Swagger UI draws. */
  | { readonly kind: "not-spec"; readonly problems: readonly Problem[] };

/** Whether Swagger UI knows the version the document says it is written in. */
function hasVersion({ openapi, swagger }: Record<string, unknown>): boolean {
  return (
    (typeof openapi === "string" && /^3\.[012]\.\d+/u.test(openapi)) || (typeof swagger === "string" && swagger.startsWith("2.0"))
  );
}

/** How deep refs into other files are followed before one is left as too deep. */
export const DEPTH = 32;

export function specOf(docs: Documents): Spec {
  const root = docs.files.get(docs.root);
  const value = root?.value;
  if (!isObject(value) || (value.openapi === undefined && value.swagger === undefined))
    return { kind: "not-spec", problems: docs.problems };
  if (!hasVersion(value))
    return {
      kind: "not-spec",
      problems: [
        ...docs.problems,
        { file: docs.root, message: "バージョンを読み取れません。openapi: 3.1.0 か swagger: \"2.0\" のように書いてください。" },
      ],
    };
  const problems = [...docs.problems];
  const expanding = new Set<string>();
  /** What stands in a ref's place. A file that could not be read is among the problems once, by its own name. */
  const unresolved = (ref: string, why: string, siblings: Record<string, unknown>, unread = false): Record<string, unknown> => {
    if (!unread) problems.push({ file: docs.root, message: why });
    return { ...siblings, description: `$ref ${ref} を展開できません。${why}`, "x-unresolved-ref": ref };
  };
  const walk = (one: unknown, where: string, left: number): unknown => {
    if (Array.isArray(one)) return one.map((item) => walk(item, where, left));
    if (!isObject(one)) return one;
    const ref = one.$ref;
    if (typeof ref === "string") {
      const { $ref: _, ...rest } = one;
      const siblings = walk(rest, where, left) as Record<string, unknown>;
      // Swagger UI's own: a ref within the document Swagger UI is given.
      if (where === docs.root && ref.startsWith("#")) return { $ref: ref, ...siblings };
      const target = resolveRef(docs, where, ref);
      if (!target.ok) return unresolved(ref, target.message, siblings, target.unread);
      const key = `${target.file}#${target.pointer}`;
      if (expanding.has(key)) return unresolved(ref, `${ref} は、ファイルをまたいで循環しています。`, siblings);
      if (left <= 0) return unresolved(ref, `${ref} は、ファイルをまたぐ参照が ${String(DEPTH)} 段を超えています。`, siblings);
      expanding.add(key);
      const expanded = walk(target.value, target.file, left - 1);
      expanding.delete(key);
      return isObject(expanded) ? { ...expanded, ...siblings } : expanded;
    }
    return Object.fromEntries(Object.entries(one).map(([key, item]) => [key, walk(item, where, left)]));
  };
  return { kind: "spec", spec: walk(value, docs.root, DEPTH) as Record<string, unknown>, problems: dedupe(problems) };
}

function dedupe(problems: readonly Problem[]): Problem[] {
  const seen = new Set<string>();
  return problems.filter((problem) => {
    const key = `${problem.file}\n${problem.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
