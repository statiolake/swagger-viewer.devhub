/**
 * The page's tree, from what is shown: pure, so it is tested without DevHub.
 *
 * Drawn entirely with DevHub's own components, so the theme, the person's
 * fonts (the UI font, and their editor font in the `codeView`), the keys and
 * the focus rings are DevHub's: no web renderer, no colours of our own.
 *
 * - a toolbar: the document, its spec and version;
 * - a split: the operations as a `list`, a section per tag (and an
 *   "Overview" row first), and the chosen row's detail: `markdown` above,
 *   its schemas as YAML in a `codeView` below.
 */

import type { PageNode, ListRow, ListSection } from "@devhub/api";
import type { ApiModel, Body, Operation } from "../openapi/model.js";
import type { Loaded } from "../protocol.js";

export const OVERVIEW = "overview";

/** Actions the page binds; their names come back to `onAction`. */
export const ACTIONS = {
  /** Open the Editor at the focused operation (`gd`, as a definition). */
  goto: "goto",
  /** The toolbar's: open the document in the Editor. */
  openFile: "open-file",
} as const;

export interface PageState {
  /** What is shown: nothing yet, or the last load's answer. */
  readonly loaded: Loaded | undefined;
  /** The focused row: an operation's id or `OVERVIEW`. */
  readonly selected: string;
  /** The Workspace's folder, to name files relative to it. */
  readonly folder: string;
}

export function render(state: PageState): PageNode[] {
  const loaded = state.loaded;
  if (loaded === undefined)
    return [
      {
        type: "empty",
        id: "none",
        message: "Open an OpenAPI or Swagger file in the Editor: this page shows the one you are on, and follows it as you save.",
      },
    ];
  if (loaded.kind === "failed")
    return [{ type: "empty", id: "failed", message: `${relative(state.folder, loaded.file)} could not be shown: ${loaded.message}` }];
  if (loaded.kind === "not-spec")
    return [{ type: "empty", id: "not-spec", message: `${relative(state.folder, loaded.file)} has no top-level openapi or swagger key.` }];
  const model = loaded.model;
  const selected = model.operations.some((op) => op.id === state.selected) ? state.selected : OVERVIEW;
  const regions: PageNode[] = [
    {
      type: "toolbar",
      id: "toolbar",
      items: [
        { kind: "text", text: `${model.title}${model.version === "" ? "" : ` ${model.version}`} · ${model.spec} · ${relative(state.folder, model.file)}` },
        { kind: "button", action: ACTIONS.openFile, label: "Open in Editor", icon: "go-to-file" },
      ],
    },
  ];
  if (model.problems.length > 0)
    regions.push({
      type: "text",
      id: "problems",
      tone: "warning",
      text: `${String(model.problems.length)} problem${model.problems.length === 1 ? "" : "s"}: ${model.problems
        .map((p) => `${relative(state.folder, p.file)} ${p.message}`)
        .join("; ")}`,
    });
  const op = model.operations.find((one) => one.id === selected);
  const schemas = op === undefined ? "" : schemaText(op);
  const detail: PageNode =
    op === undefined
      ? { type: "markdown", id: "detail", text: overview(model) }
      : schemas === ""
        ? { type: "markdown", id: "detail", text: operationMarkdown(op) }
        : {
            type: "split",
            id: "detail-split",
            direction: "vertical",
            size: 0.55,
            panes: [
              { type: "markdown", id: "detail", text: operationMarkdown(op) },
              { type: "codeView", id: "schemas", source: { text: schemas }, language: "yaml" },
            ],
          };
  regions.push({
    type: "split",
    id: "main",
    direction: "horizontal",
    size: 0.4,
    panes: [
      {
        type: "list",
        id: "operations",
        focus: selected,
        sections: sections(model),
        actions: [{ name: ACTIONS.goto, label: "Open in the Editor at this operation", key: "gd" }],
      },
      detail,
    ],
  });
  return regions;
}

function sections(model: ApiModel): ListSection[] {
  const overviewRow: ListRow = { id: OVERVIEW, label: "Overview", description: model.servers[0] ?? "", icon: "info" };
  return [
    { id: "api", title: model.title, rows: [overviewRow] },
    ...model.tags.map((tag) => {
      const ops = model.operations.filter((op) => op.tags.includes(tag.name));
      return {
        id: `tag:${tag.name}`,
        title: tag.name,
        badge: ops.length,
        rows: ops.map(
          (op): ListRow => ({
            // An operation under several tags is one row per tag; the id is the
            // operation's in its first tag, so the focus has one home.
            id: op.tags[0] === tag.name ? op.id : `${tag.name}\u0000${op.id}`,
            label: `${op.method} ${op.path}`,
            description: op.summary,
            ...(op.deprecated ? { badge: "deprecated" } : {}),
            ...(op.operationId === "" ? {} : { detail: op.operationId }),
          }),
        ),
      };
    }),
  ];
}

/** The operation a row stands for (a row repeated under another tag included). */
export function operationOfRow(row: string): string {
  const cut = row.indexOf("\u0000");
  return cut < 0 ? row : row.slice(cut + 1);
}

function overview(model: ApiModel): string {
  const lines = [`# ${model.title}`, "", `${model.spec}${model.version === "" ? "" : ` · version ${model.version}`}`];
  if (model.description !== "") lines.push("", model.description);
  if (model.servers.length > 0) lines.push("", "## Servers", "", ...model.servers.map((s) => `- \`${s}\``));
  const described = model.tags.filter((tag) => tag.description !== "");
  if (described.length > 0) lines.push("", "## Tags", "", ...described.map((tag) => `- **${tag.name}**: ${tag.description}`));
  lines.push("", `${String(model.operations.length)} operation${model.operations.length === 1 ? "" : "s"}.`);
  return lines.join("\n");
}

export function operationMarkdown(op: Operation): string {
  const lines = [`# \`${op.method}\` \`${op.path}\``];
  if (op.deprecated) lines.push("", "**Deprecated.**");
  if (op.summary !== "") lines.push("", op.summary);
  if (op.description !== "") lines.push("", op.description);
  if (op.operationId !== "") lines.push("", `Operation id: \`${op.operationId}\``);
  if (op.parameters.length > 0) {
    lines.push("", "## Parameters", "", "| Name | In | Type | Required | Description |", "| --- | --- | --- | --- | --- |");
    for (const p of op.parameters)
      lines.push(`| \`${cell(p.name)}\` | ${p.in} | ${cell(p.type)} | ${p.required ? "yes" : "no"} | ${cell(p.description)} |`);
  }
  if (op.requestBody !== null) {
    lines.push("", "## Request body", "");
    lines.push(`${op.requestBody.required ? "Required" : "Optional"}: ${media(op.requestBody.bodies)}.`);
    if (op.requestBody.description !== "") lines.push("", op.requestBody.description);
  }
  if (op.responses.length > 0) {
    lines.push("", "## Responses", "", "| Status | Description | Media |", "| --- | --- | --- |");
    for (const r of op.responses) lines.push(`| ${r.status} | ${cell(r.description)} | ${cell(media(r.bodies))} |`);
  }
  return lines.join("\n");
}

/** The operation's schemas as one YAML text, each under a comment naming it. */
export function schemaText(op: Operation): string {
  const parts: string[] = [];
  for (const body of op.requestBody?.bodies ?? [])
    if (body.schema !== "") parts.push(`# request body${body.media === "" ? "" : ` (${body.media})`}\n${body.schema}`);
  for (const r of op.responses)
    for (const body of r.bodies)
      if (body.schema !== "") parts.push(`# ${r.status}${body.media === "" ? "" : ` (${body.media})`}\n${body.schema}`);
  return parts.join("\n").trimEnd();
}

function media(bodies: readonly Body[]): string {
  return bodies.map((b) => (b.media === "" ? "schema" : b.media)).join(", ") || "none";
}

function cell(text: string): string {
  return text.replace(/\|/gu, "\\|").replace(/\r?\n/gu, " ");
}

export function relative(folder: string, file: string): string {
  const prefix = folder.endsWith("/") ? folder : `${folder}/`;
  return file.startsWith(prefix) ? file.slice(prefix.length) : file;
}
