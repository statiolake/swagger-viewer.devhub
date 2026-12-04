/**
 * What the two parts say to each other (`ctx.part(role).call`). One place,
 * so the method names and the answers' shapes cannot drift.
 */
import type { ApiModel } from "./openapi/model.js";

/** The machine part's methods. */
export const MACHINE = {
  /** `load(file)`: the document at `file` (a machine path), and it watched. */
  load: "load",
} as const;

/** The ui part's methods. */
export const UI = {
  /** `changed(workspace, file)`: a file the shown document is read from changed. */
  changed: "changed",
} as const;

export type Loaded =
  | { readonly kind: "model"; readonly model: ApiModel }
  /** The file has no top-level `openapi` or `swagger`. */
  | { readonly kind: "not-spec"; readonly file: string }
  | { readonly kind: "failed"; readonly file: string; readonly message: string };
