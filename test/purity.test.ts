// The extension uses DevHub through `@devhub/api` alone: no `electron`,
// nothing of DevHub's own, and of packages only `yaml` (the machine part's
// parser). The `ui` part is a Worker with no Node: what it imports with a
// value is itself, the protocol and the API; the model's types are types.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) ? [path] : [];
  });
}

/** Each import's specifier, and whether it is `import type`. */
function imports(file: string): { specifier: string; typeOnly: boolean }[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/\bimport\s+(type\s+)?[^;]*?\bfrom\s+["']([^"']+)["']/gu)].map((m) => ({
    specifier: m[2]!,
    typeOnly: m[1] !== undefined,
  }));
}

describe("src", () => {
  it("imports only @devhub/api, yaml, Node and itself", () => {
    const foreign: string[] = [];
    for (const file of sources(SRC))
      for (const { specifier } of imports(file)) {
        if (
          specifier === "@devhub/api" ||
          specifier === "yaml" ||
          specifier.startsWith("node:") ||
          (specifier.startsWith(".") && !relative(SRC, resolve(dirname(file), specifier)).startsWith(".."))
        )
          continue;
        foreign.push(`${relative(SRC, file)}: ${specifier}`);
      }
    expect(foreign).toEqual([]);
  });

  it("keeps the ui part to what a Worker has", () => {
    const UI = join(SRC, "ui");
    const refused: string[] = [];
    for (const file of sources(UI))
      for (const { specifier, typeOnly } of imports(file)) {
        if (typeOnly) continue;
        const local = specifier.startsWith(".") ? resolve(dirname(file), specifier) : undefined;
        if (
          specifier.startsWith("node:") ||
          specifier === "yaml" ||
          (local !== undefined && relative(UI, local).startsWith("..") && local !== join(SRC, "protocol.js"))
        )
          refused.push(`${relative(SRC, file)}: ${specifier}`);
      }
    expect(sources(UI).length).toBeGreaterThan(0);
    expect(refused).toEqual([]);
  });
});
