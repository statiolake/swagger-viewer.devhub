/**
 * An OpenAPI 3.x or Swagger 2.0 document as the page draws it: one shape for
 * both, JSON all through (it travels from the machine part to the ui part).
 * Schemas are dereferenced (`dereference`) and given as YAML text, which the
 * page shows in a `codeView`.
 */

import { stringify } from "yaml";
import { dereference, isObject, lineOf, type Documents, type Problem } from "./documents.js";

export const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

export interface Parameter {
  readonly name: string;
  readonly in: string;
  readonly required: boolean;
  readonly type: string;
  readonly description: string;
}

export interface Body {
  /** The media type (`application/json`), or `""` for Swagger 2's response schema. */
  readonly media: string;
  readonly schema: string;
}

export interface Response {
  readonly status: string;
  readonly description: string;
  readonly bodies: readonly Body[];
}

export interface Operation {
  /** `GET /pets`: unique in a document. */
  readonly id: string;
  readonly method: string;
  readonly path: string;
  readonly summary: string;
  readonly description: string;
  readonly operationId: string;
  readonly deprecated: boolean;
  readonly tags: readonly string[];
  readonly parameters: readonly Parameter[];
  readonly requestBody: { readonly required: boolean; readonly description: string; readonly bodies: readonly Body[] } | null;
  readonly responses: readonly Response[];
  /** Where it is written, for `gd`. */
  readonly file: string;
  readonly line: number | null;
}

export interface ApiModel {
  readonly file: string;
  /** `OpenAPI 3.1.0`, `Swagger 2.0`. */
  readonly spec: string;
  readonly title: string;
  readonly version: string;
  readonly description: string;
  readonly servers: readonly string[];
  /** Tags in the document's order, then those only operations name, then `default`. */
  readonly tags: readonly { readonly name: string; readonly description: string }[];
  readonly operations: readonly Operation[];
  readonly problems: readonly Problem[];
}

/** Which spec a document's top level says, if any. */
export function specOf(value: unknown): string | undefined {
  if (!isObject(value)) return undefined;
  if (typeof value.openapi === "string") return `OpenAPI ${value.openapi}`;
  if (value.swagger !== undefined) return `Swagger ${String(value.swagger)}`;
  return undefined;
}

export function buildModel(docs: Documents): ApiModel | undefined {
  const root = docs.files.get(docs.root);
  const spec = specOf(root?.value);
  if (root === undefined || spec === undefined || !isObject(root.value)) return undefined;
  const doc = root.value;
  const swagger2 = spec.startsWith("Swagger");
  const problems: Problem[] = [...docs.problems];
  const deref = (value: unknown): unknown => dereference(docs, docs.root, value);
  const info = isObject(doc.info) ? doc.info : {};

  const operations: Operation[] = [];
  const paths = isObject(doc.paths) ? doc.paths : {};
  for (const [path, rawItem] of Object.entries(paths)) {
    const item = deref(rawItem);
    if (!isObject(item)) continue;
    const shared = Array.isArray(item.parameters) ? item.parameters : [];
    for (const method of METHODS) {
      const op = item[method];
      if (!isObject(op)) continue;
      const params = mergeParameters(shared, Array.isArray(op.parameters) ? op.parameters : []);
      const body = swagger2 ? params.find((p) => p.in === "body") : undefined;
      const formData = swagger2 ? params.filter((p) => p.in === "formData") : [];
      const consumes = mediaTypes(op.consumes ?? doc.consumes, "application/json");
      const produces = mediaTypes(op.produces ?? doc.produces, "");
      const requestBody: Operation["requestBody"] = swagger2
        ? body !== undefined
          ? {
              required: body.required === true,
              description: text(body.description),
              bodies: consumes.map((media) => ({ media, schema: yaml(body.schema) })),
            }
          : formData.length > 0
            ? {
                required: formData.some((p) => p.required === true),
                description: "",
                bodies: [{ media: consumes.includes("multipart/form-data") ? "multipart/form-data" : "application/x-www-form-urlencoded", schema: yaml(formSchema(formData)) }],
              }
            : null
        : isObject(op.requestBody)
          ? (() => {
              const rb = deref(op.requestBody) as Record<string, unknown>;
              return {
                required: rb.required === true,
                description: text(rb.description),
                bodies: contentBodies(rb.content),
              };
            })()
          : null;
      const responses = Object.entries(isObject(op.responses) ? op.responses : {}).map(([status, raw]) => {
        const r = deref(raw);
        const response = isObject(r) ? r : {};
        return {
          status,
          description: text(response.description),
          bodies: swagger2
            ? response.schema === undefined
              ? []
              : produces.map((media) => ({ media, schema: yaml(response.schema) }))
            : contentBodies(response.content),
        };
      });
      const id = `${method.toUpperCase()} ${path}`;
      operations.push({
        id,
        method: method.toUpperCase(),
        path,
        summary: text(op.summary),
        description: text(op.description),
        operationId: text(op.operationId),
        deprecated: op.deprecated === true,
        tags: Array.isArray(op.tags) && op.tags.length > 0 ? op.tags.map(String) : ["default"],
        parameters: params
          .filter((p) => !(swagger2 && (p.in === "body" || p.in === "formData")))
          .map((p) => ({
            name: text(p.name),
            in: text(p.in),
            required: p.required === true,
            type: typeOf(swagger2 ? p : p.schema),
            description: text(p.description),
          })),
        requestBody,
        responses,
        file: docs.root,
        line: lineOf(root, ["paths", path, method]) ?? null,
      });
    }
  }

  const declared = Array.isArray(doc.tags) ? doc.tags.filter(isObject) : [];
  const tags = declared.map((tag) => ({ name: text(tag.name), description: text(tag.description) }));
  for (const op of operations)
    for (const tag of op.tags) if (!tags.some((one) => one.name === tag)) tags.push({ name: tag, description: "" });

  return {
    file: docs.root,
    spec,
    title: text(info.title) || "(untitled)",
    version: text(info.version),
    description: text(info.description),
    servers: swagger2
      ? typeof doc.host === "string"
        ? (mediaTypes(doc.schemes, "https") as string[]).map((scheme) => `${scheme}://${String(doc.host)}${text(doc.basePath)}`)
        : []
      : (Array.isArray(doc.servers) ? doc.servers : []).filter(isObject).map((s) => text(s.url)),
    tags: tags.filter((tag) => operations.some((op) => op.tags.includes(tag.name))),
    operations,
    problems,
  };

  function mergeParameters(shared: unknown[], own: unknown[]): Record<string, unknown>[] {
    const out = new Map<string, Record<string, unknown>>();
    for (const raw of [...shared, ...own]) {
      const p = deref(raw);
      if (!isObject(p)) continue;
      out.set(`${text(p.in)}\u0000${text(p.name)}`, p);
    }
    return [...out.values()];
  }

  function contentBodies(content: unknown): Body[] {
    const c = deref(content);
    if (!isObject(c)) return [];
    return Object.entries(c).map(([media, raw]) => ({
      media,
      schema: isObject(raw) && raw.schema !== undefined ? yaml(raw.schema) : "",
    }));
  }
}

function formSchema(fields: Record<string, unknown>[]): unknown {
  return {
    type: "object",
    properties: Object.fromEntries(fields.map((f) => [text(f.name), { type: f.type, ...(f.description ? { description: f.description } : {}) }])),
    required: fields.filter((f) => f.required === true).map((f) => text(f.name)),
  };
}

/** A schema's type in a few words: `string`, `array of Pet`, `integer (int64)`. */
export function typeOf(schema: unknown): string {
  if (!isObject(schema)) return "";
  const named = typeof schema.$ref === "string" ? schema.$ref.split("/").pop() : undefined;
  if (named !== undefined && schema.type === undefined) return named;
  const type = Array.isArray(schema.type) ? schema.type.join(" | ") : text(schema.type);
  if (type === "array") return `array of ${typeOf(schema.items) || "any"}`;
  if (Array.isArray(schema.enum)) return `${type || "enum"}: ${schema.enum.map(String).join(" | ")}`;
  const format = text(schema.format);
  return format === "" ? type : `${type} (${format})`;
}

function mediaTypes(value: unknown, fallback: string): string[] {
  return Array.isArray(value) && value.length > 0 ? value.map(String) : [fallback];
}

function yaml(value: unknown): string {
  return value === undefined ? "" : stringify(value, { aliasDuplicateObjects: false, lineWidth: 0 });
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
}
