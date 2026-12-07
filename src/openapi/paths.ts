/**
 * POSIX paths for the `ui` part, a Worker with no Node (`node:path` is not
 * there): the files are the machine's, named as DevHub names them to a `ui`
 * part (absolute, `/`-separated).
 */

/** `path` with `.` and `..` segments and repeated `/` folded. */
export function normalize(path: string): string {
  const absolute = path.startsWith("/");
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else if (!absolute) out.push("..");
      continue;
    }
    out.push(segment);
  }
  const joined = out.join("/");
  return absolute ? `/${joined}` : joined === "" ? "." : joined;
}

/** The folder `path` is in. */
export function dirname(path: string): string {
  const normal = normalize(path);
  const at = normal.lastIndexOf("/");
  if (at < 0) return ".";
  return at === 0 ? "/" : normal.slice(0, at);
}

export function join(...parts: readonly string[]): string {
  return normalize(parts.filter((part) => part !== "").join("/"));
}

/** The last segment of `path`. */
export function basename(path: string): string {
  const normal = normalize(path);
  return normal.slice(normal.lastIndexOf("/") + 1);
}
