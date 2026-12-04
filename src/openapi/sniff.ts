/**
 * Whether a file's head looks like an OpenAPI or Swagger document: a
 * top-level `openapi` or `swagger` key in its first 8 KiB (YAML at column 0,
 * or a JSON key). Cheap, so a `package-lock.json` the person switches to is
 * dismissed without being parsed; `specOf` decides for real after parsing.
 * DevHub's own file-kind test (the manifest's `keys`) is the same rule.
 */
export const HEAD = 8 * 1024;

export function looksLikeSpec(text: string): boolean {
  const head = text.slice(0, HEAD);
  return /^["']?(?:openapi|swagger)["']?[ \t]*:/mu.test(head) || /"(?:openapi|swagger)"\s*:/u.test(head);
}
