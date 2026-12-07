// The extension uses DevHub through `@devhub/api` alone: no `electron`,
// nothing of DevHub's own, and of packages only `yaml` (the parser). Its one
// part, `ui`, is a Worker with no Node: nothing in src imports `node:`.
// Swagger UI is the frame's (page/), never the part's.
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

/** Each import's specifier. */
function imports(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/\bimport\s+(?:type\s+)?[^;]*?\bfrom\s+["']([^"']+)["']/gu)].map((m) => m[1]!);
}

describe("src", () => {
  it("imports only @devhub/api, yaml and itself: no Node, since the ui part is a Worker", () => {
    const foreign: string[] = [];
    for (const file of sources(SRC))
      for (const specifier of imports(file)) {
        if (
          specifier === "@devhub/api" ||
          specifier === "yaml" ||
          (specifier.startsWith(".") && !relative(SRC, resolve(dirname(file), specifier)).startsWith(".."))
        )
          continue;
        foreign.push(`${relative(SRC, file)}: ${specifier}`);
      }
    expect(sources(SRC).length).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
  });
});
