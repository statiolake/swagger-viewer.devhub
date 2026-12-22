import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDocuments } from "../src/openapi/documents.js";
import { basename, dirname, join as joinPath, normalize } from "../src/openapi/paths.js";
import { specOf } from "../src/openapi/spec.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const read = (path: string) => readFile(path, "utf8");

describe("the document Swagger UI is given", () => {
  it("brings in every file a ref reaches, leaving the document's own refs to Swagger UI", async () => {
    const docs = await loadDocuments(join(FIXTURES, "petstore/openapi.yaml"), read);
    const result = specOf(docs);
    if (result.kind !== "spec") throw new Error(result.kind);
    const spec = result.spec as any;
    expect(spec.openapi).toBe("3.1.0");
    // A ref within the document stays: Swagger UI resolves and names it.
    expect(spec.paths["/pets"].get.parameters[0]).toEqual({ $ref: "#/components/parameters/limit" });
    // A ref into another file is what it names, and so are the refs in that file.
    const pet = spec.paths["/pets"].post.requestBody.content["application/json"].schema;
    expect(pet.properties.id).toEqual({ type: "integer", format: "int64" });
    expect(pet.properties.owner.properties["a/b~c"]).toEqual({ type: "string" });
    // What cannot be followed says so, and is no ref Swagger UI would fetch.
    expect(pet.properties.parent["x-unresolved-ref"]).toBe("#");
    expect(pet.properties.parent.description).toMatch(/ファイルをまたいで循環/u);
    expect(pet.properties.owner.properties.missing.description).toMatch(/nowhere\.yaml: 読み込めませんでした/u);
    expect(JSON.stringify(spec)).not.toMatch(/"\$ref":"\.\//u);
    // A file that could not be read is named once.
    const named = result.problems.filter((problem) => `${problem.file} ${problem.message}`.includes("nowhere.yaml"));
    expect(named.map((problem) => problem.file)).toEqual([join(FIXTURES, "petstore/schemas/nowhere.yaml")]);
  });

  it("takes Swagger 2.0 in JSON", async () => {
    const docs = await loadDocuments(join(FIXTURES, "swagger2.json"), read);
    const result = specOf(docs);
    expect(result).toMatchObject({ kind: "spec", spec: { swagger: "2.0" } });
  });

  it("is nothing for a file that is not a document", async () => {
    const docs = await loadDocuments("/w/config.yaml", () => Promise.resolve("name: x\n"));
    expect(specOf(docs).kind).toBe("not-spec");
  });

  it("is nothing, with the reason, for a version Swagger UI does not know", async () => {
    for (const text of ["openapi: [\n", "openapi: 4.0.0\n", "swagger: 2.0\n"]) {
      const spec = specOf(await loadDocuments("/w/api.yaml", () => Promise.resolve(text)));
      expect(spec.kind).toBe("not-spec");
      expect(spec.problems.at(-1)?.message).toMatch(/バージョンを読み取れません/u);
    }
  });

  it("says a remote ref, never fetching it", async () => {
    const text = "openapi: 3.0.0\ninfo: { title: t, version: '1' }\npaths: {}\ncomponents:\n  schemas:\n    A: { $ref: 'https://example.com/a.json' }\n";
    const result = specOf(await loadDocuments("/w/api.yaml", () => Promise.resolve(text)));
    if (result.kind !== "spec") throw new Error(result.kind);
    expect((result.spec as any).components.schemas.A.description).toMatch(/ネットワーク上のファイルへの参照/u);
  });
});

describe("POSIX paths without Node", () => {
  it("folds, joins and splits as node:path/posix does", () => {
    expect(normalize("/w/api/../s/./x.yaml")).toBe("/w/s/x.yaml");
    expect(normalize("/../x")).toBe("/x");
    expect(joinPath("/w/api", "../s/x.yaml")).toBe("/w/s/x.yaml");
    expect(dirname("/w/api/openapi.yaml")).toBe("/w/api");
    expect(dirname("/x")).toBe("/");
    expect(basename("/w/api/openapi.yaml")).toBe("openapi.yaml");
  });
});
