import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDocuments, pointerTokens, refFile, resolveRef } from "../src/openapi/documents.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const read = (path: string) => readFile(path, "utf8");

describe("documents and $ref", () => {
  it("reads the document and every file its refs reach, once each, and says the ones it cannot", async () => {
    const root = join(FIXTURES, "petstore/openapi.yaml");
    const docs = await loadDocuments(root, read);
    expect([...docs.files.keys()].map((f) => f.slice(FIXTURES.length + 1))).toEqual([
      "petstore/openapi.yaml",
      "petstore/schemas/pet.yaml",
      "petstore/schemas/owner.yaml",
    ]);
    expect(docs.problems).toHaveLength(1);
    expect(docs.problems[0]!.file).toBe(join(FIXTURES, "petstore/schemas/nowhere.yaml"));
    expect(docs.problems[0]!.message).toMatch(/^読み込めませんでした/u);
    expect(docs.problems[0]!.why).toMatch(/ENOENT/u);
  });

  it("resolves relative files and RFC 6901 pointers", async () => {
    const docs = await loadDocuments(join(FIXTURES, "petstore/openapi.yaml"), read);
    const owner = resolveRef(docs, join(FIXTURES, "petstore/schemas/pet.yaml"), "./owner.yaml#/definitions/Owner/properties/a~1b~0c");
    expect(owner).toMatchObject({ ok: true, value: { type: "string" } });
    expect(resolveRef(docs, docs.root, "#/components/nothing")).toMatchObject({ ok: false });
    expect(resolveRef(docs, docs.root, "https://example.com/x.json")).toEqual({
      ok: false,
      message: "https://example.com/x.json は読み込みません。ネットワーク上のファイルへの参照です。",
    });
    expect(pointerTokens("/a~1b/c%20d/~0")).toEqual(["a/b", "c d", "~"]);
    expect(refFile("/w/api/openapi.yaml", "../s/x.yaml#/a")).toBe("/w/s/x.yaml");
    expect(refFile("/w/api/openapi.yaml", "#/a")).toBeUndefined();
  });

  it("says a file that is not YAML, with its line", async () => {
    const docs = await loadDocuments("/x.yaml", () => Promise.resolve("openapi: 3.0.0\ninfo: [\n"));
    expect(docs.problems[0]?.message).toMatch(/^\d+ 行目を YAML として読めません/u);
  });
});
