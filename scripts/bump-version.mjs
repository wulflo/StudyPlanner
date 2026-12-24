#!/usr/bin/env node
/**
 * bump-version.mjs — sube la versión en todas las fuentes de release.
 *
 * Uso:
 *   npm run release:bump -- 0.2.6
 *
 * Actualiza: package.json + package-lock.json, Cargo.toml, Cargo.lock (solo los
 * cinco crates del workspace), src-tauri/tauri.conf.json, snap/snapcraft.yaml y
 * el metainfo de Flatpak (vía sync-packaging-version), badges y tablas de los
 * README, docs/CHECKLIST.md, docs/Estructure.md, docs/RELEASE.md,
 * docs/UPDATER.md, .github/workflows/release.yml, los datos de demo y una
 * sección vacía del CHANGELOG.
 *
 * No commitea ni taggea: revisa el diff y publica a mano.
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncPackagingVersion } from "./sync-packaging-version.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Escapa todos los metacaracteres para construir un RegExp desde texto. */
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Uso: npm run release:bump -- X.Y.Z");
  process.exit(1);
}
if (
  (() => {
    try {
      return Boolean(
        execSync(`git tag -l v${version}`, {
          cwd: ROOT,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim(),
      );
    } catch {
      return false; // Fuera de un repo git (pruebas del script).
    }
  })()
) {
  console.error(`El tag v${version} ya existe.`);
  process.exit(1);
}

const read = (relative) => readFileSync(path.join(ROOT, relative), "utf8");
const write = (relative, text) =>
  writeFileSync(path.join(ROOT, relative), text);
const previous = JSON.parse(read("package.json")).version;
let failed = false;
const replaceIn = (relative, pattern, replacement) => {
  const before = read(relative);
  const after = before.replace(pattern, replacement);
  if (after === before) {
    console.error(`Sin cambio en ${relative}: revisa el patrón ${pattern}.`);
    failed = true;
    return;
  }
  write(relative, after);
};

// 1) package.json + package-lock.json (la raíz de ambos).
const versionPattern = new RegExp(
  `("version":\\s*")${escapeRegExp(previous)}(")`,
  "g",
);
replaceIn("package.json", versionPattern, `$1${version}$2`);
replaceIn("package-lock.json", versionPattern, `$1${version}$2`);

// 2) Fuentes que el tag debe igualar.
replaceIn("Cargo.toml", /^version = "[^"]+"/m, `version = "${version}"`);
replaceIn(
  "Cargo.lock",
  /(name = "(?:study-planner|study-planner-core|study-planner-store|study-planner-transfer|study-planner-updater)"\r?\nversion = ")[^"]+(")/g,
  `$1${version}$2`,
);
replaceIn(
  "src-tauri/tauri.conf.json",
  /("version":\s*")[^"]+(")/,
  `$1${version}$2`,
);

// 3) Empaquetado derivado (snap + Flatpak).
const packaged = syncPackagingVersion();

// 4) Citas de la versión en docs, README, workflow y datos de demo.
for (const file of [
  ".github/workflows/release.yml",
  "README.md",
  "README.es.md",
  "docs/CHECKLIST.md",
  "docs/Estructure.md",
  "docs/RELEASE.md",
  "docs/UPDATER.md",
  "src/dev/demo/handlers.ts",
]) {
  replaceIn(file, new RegExp(escapeRegExp(previous), "g"), version);
}

// 5) Sección vacía del CHANGELOG, delante de la versión anterior.
const changelog = read("CHANGELOG.md");
if (!changelog.includes(`## [${version}]`)) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const eol = changelog.includes("\r\n") ? "\r\n" : "\n";
  const section = `## [${version}] — ${today}${eol}${eol}`;
  const previousHeading = `## [${previous}]`;
  const next = changelog.includes(previousHeading)
    ? changelog.replace(previousHeading, `${section}${previousHeading}`)
    : changelog.replace(/(## \[Unreleased\][ \t]*\r?\n)/, `$1${eol}${section}`);
  if (next !== changelog) {
    write("CHANGELOG.md", next);
  } else {
    console.error("Sin cambio en CHANGELOG.md: revisa el patrón.");
    failed = true;
  }
}

console.log(`\nVersión ${previous} → ${version}`);
console.log(
  `Empaquetado: ${packaged.changed.length ? packaged.changed.join(", ") : "ya sincronizado"}`,
);
if (failed) {
  console.error(
    "\nAlguna fuente no se pudo actualizar: revisa los mensajes anteriores.",
  );
  process.exit(1);
}
console.log("\nPendiente a mano:");
console.log(
  "  1. Escribe la entrada del CHANGELOG y las novedades del README.",
);
console.log("  2. npm run check && bash scripts/check.sh");
console.log(`  3. git add -A && git commit -m "chore: release v${version}"`);
console.log(
  `  4. git tag -a v${version} -m "v${version}" && git push origin main && git push origin v${version}`,
);
