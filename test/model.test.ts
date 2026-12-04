import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "../src/machine/index.js";
import { typeOf } from "../src/openapi/model.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const read = (path: string) => readFile(path, "utf8");

describe("the model", () => {
  it("draws OpenAPI 3 from YAML across files", async () => {
    const { loaded, files } = await load(join(FIXTURES, "petstore/openapi.yaml"), read);
    expect(files).toHaveLength(3);
    if (loaded.kind !== "model") throw new Error(loaded.kind);
    const model = loaded.model;
    expect(model).toMatchObject({
      spec: "OpenAPI 3.1.0",
      title: "Petstore",
      version: "1.2.0",
      servers: ["https://petstore.example.com/v1"],
      tags: [
        { name: "pets", description: "Everything about pets" },
        { name: "default", description: "" },
      ],
    });
    expect(model.operations.map((op) => [op.id, op.line])).toEqual([
      ["GET /pets", 13],
      ["POST /pets", 28],
      ["GET /pets/{petId}", 46],
    ]);
    const list = model.operations[0]!;
    expect(list.parameters).toEqual([
      { name: "limit", in: "query", required: false, type: "integer (int32)", description: "How many | at most" },
    ]);
    expect(list.responses[0]!.bodies[0]!.schema).toContain("name:\n");
    const one = model.operations[2]!;
    expect(one.deprecated).toBe(true);
    expect(one.parameters.map((p) => p.name)).toEqual(["petId"]);
    expect(one.responses.map((r) => r.status)).toEqual(["200", "default"]);
    expect(one.responses[1]!.bodies[0]!.schema).toContain("x-devhub-unresolved");
    expect(model.problems).toHaveLength(1);
  });

  it("draws Swagger 2 from JSON: the body parameter is the request body", async () => {
    const { loaded } = await load(join(FIXTURES, "swagger2.json"), read);
    if (loaded.kind !== "model") throw new Error(loaded.kind);
    const op = loaded.model.operations[0]!;
    expect(loaded.model.spec).toBe("Swagger 2.0");
    expect(loaded.model.servers).toEqual(["https://api.example.com/v2"]);
    expect(op.parameters.map((p) => [p.name, p.type])).toEqual([["X-Trace", "string"]]);
    expect(op.requestBody?.required).toBe(true);
    expect(op.requestBody?.bodies[0]?.media).toBe("application/json");
    expect(op.responses[0]!.bodies[0]!.schema).toContain("tags:");
  });

  it("says a file that is no document, and one that cannot be read", async () => {
    expect((await load("/x.yaml", () => Promise.resolve("name: x\n"))).loaded).toEqual({ kind: "not-spec", file: "/x.yaml" });
    const missing = (await load("/nope.yaml", () => Promise.reject(new Error("ENOENT")))).loaded;
    expect(missing).toEqual({ kind: "failed", file: "/nope.yaml", message: "cannot be read: ENOENT" });
  });

  it("names a schema's type in a few words", () => {
    expect(typeOf({ type: "array", items: { $ref: "#/components/schemas/Pet" } })).toBe("array of Pet");
    expect(typeOf({ type: "string", enum: ["a", "b"] })).toBe("string: a | b");
  });
});

describe("the head test", () => {
  it("dismisses a file without parsing it, and takes YAML and JSON documents", async () => {
    const { looksLikeSpec } = await import("../src/openapi/sniff.js");
    expect(looksLikeSpec('{\n  "name": "x",\n  "lockfileVersion": 3\n}')).toBe(false);
    expect(looksLikeSpec("swagger: '2.0'\n")).toBe(true);
    expect(looksLikeSpec('{"info":{},"openapi":"3.0.0"}')).toBe(true);
    let reads = 0;
    const loaded = await load("/package-lock.json", () => {
      reads += 1;
      return Promise.resolve('{"name":"x","packages":{"a":{"$ref":"./b.json"}}}');
    });
    expect(loaded.loaded.kind).toBe("not-spec");
    expect(reads).toBe(1);
  });
});
