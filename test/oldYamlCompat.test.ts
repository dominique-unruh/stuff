/**
 * Byte-level compatibility with the old (Scala/moultingyaml/SnakeYAML) server.
 *
 * `fixtures/old-yaml-corpus.json` was produced by feeding random items to the *old server's code*
 * (YamlDb.parse + YamlRW.itemFormat.write(...).prettyPrint). Each entry holds the item and the
 * exact text the old server wrote for it.
 *
 * To check against a larger corpus generated locally (see `tools/old-yaml/`), set
 * OLD_YAML_CORPUS_DIR to a directory with `*.in` (JSON) / `*.out` (old YAML output) pairs.
 */
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseItem, serializeItem } from "../server/src/yaml/itemYaml.ts";
import type { Item } from "../shared/item.ts";

export interface RawItem {
  id: number; name: string; description?: string; photos?: string[]; codes?: string[];
  lastmodified: number; location?: number; prevlocation?: number;
}

function toItem(raw: RawItem): Item {
  const item: Item = {
    id: String(raw.id), name: raw.name, description: raw.description ?? "",
    photos: raw.photos ?? [], codes: raw.codes ?? [], files: [], lastModified: raw.lastmodified,
  };
  if (raw.location !== undefined) item.location = String(raw.location);
  if (raw.prevlocation !== undefined) item.previousLocation = String(raw.prevlocation);
  return item;
}

/**
 * @param inputText the input as given to the old server (JSON syntax, which is YAML)
 * @param expected what the old server wrote after reading `inputText`
 * @param reparsed what the old server wrote after reading `expected`
 *   (not always equal to `expected`: SnakeYAML is not round-trip stable for NEL characters)
 */
function check(inputText: string, expected: string, reparsed: string) {
  const item = toItem(JSON.parse(inputText));
  // Writer produces the same bytes as the old server
  expect(serializeItem(item)).toBe(expected);
  // Reader reads the old server's files the same way the old server does
  expect(serializeItem(parseItem(expected))).toBe(reparsed);
  // Reader reads flow-style (JSON-like) YAML the same way the old server does
  expect(serializeItem(parseItem(inputText))).toBe(expected);
}

describe("old YAML compatibility", () => {
  const corpus = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/old-yaml-corpus.json"), "utf-8")) as
    { input: string; output: string; reparsed: string }[];

  test("corpus is non-trivial", () => {
    expect(corpus.length).toBeGreaterThan(500);
  });

  test("serialize/parse matches old server on fixture corpus", () => {
    for (const { input, output, reparsed } of corpus) {
      try {
        check(input, output, reparsed);
      } catch (e) {
        throw new Error(`Mismatch for ${input}\n${e}`);
      }
    }
  });

  const dir = process.env.OLD_YAML_CORPUS_DIR;
  test.skipIf(!dir || !existsSync(dir))("serialize/parse matches old server on local corpus", () => {
    let n = 0;
    for (const f of readdirSync(dir!).filter(f => f.endsWith(".in"))) {
      const base = join(dir!, f.slice(0, -3));
      if (!existsSync(base + ".out")) continue;
      const input = readFileSync(base + ".in", "utf-8");
      const output = readFileSync(base + ".out", "utf-8");
      const reparsed = readFileSync(base + ".out2", "utf-8");
      try {
        check(input, output, reparsed);
      } catch (e) {
        throw new Error(`Mismatch for ${f}: ${input}\n${e}`);
      }
      n++;
    }
    expect(n).toBeGreaterThan(0);
  });

  test("example DB items parse", () => {
    for (const f of ["1234.yaml", "5678.yaml"]) {
      const item = parseItem(readFileSync(join(import.meta.dirname, "../example/items", f), "utf-8"));
      expect(item.id).toBe(f.replace(".yaml", ""));
    }
  });
});
