import { describe, expect, it } from "vitest";
import ar from "../locales/ar";
import en from "../locales/en";
import es from "../locales/es";
import hi from "../locales/hi";

function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

function lookup(dictionary: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (current, key) => (current as Record<string, unknown>)[key],
      dictionary,
    );
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
}

const reference = keyPaths(en).sort();
const translations = { es, hi, ar };

describe("locales", () => {
  for (const [name, dictionary] of Object.entries(translations)) {
    it(`${name} mantiene las claves de en`, () => {
      expect(keyPaths(dictionary).sort()).toEqual(reference);
    });

    it(`${name} conserva los placeholders de en`, () => {
      for (const path of reference) {
        const source = lookup(en, path);
        const target = lookup(dictionary, path);
        if (typeof source !== "string") {
          continue;
        }
        expect(typeof target, path).toBe("string");
        expect(placeholders(target as string), path).toEqual(
          placeholders(source),
        );
      }
    });
  }
});
