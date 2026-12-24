#!/usr/bin/env node
/**
 * sync-packaging-version.mjs — deriva la versión de empaquetado desde
 * `package.json`:
 *
 *   - `snap/snapcraft.yaml` → `version`
 *   - `packaging/flatpak/flathub/io.github.wulflo.StudyPlanner.metainfo.xml` →
 *     entrada `<release version="…" date="…">` (solo la añade si falta)
 *
 * Es idempotente. Lo llama `scripts/bump-version.mjs` y puede llamarlo el
 * workflow de empaquetado de Linux antes de construir Snap/Flatpak.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const METAINFO =
  "packaging/flatpak/flathub/io.github.wulflo.StudyPlanner.metainfo.xml";

const eolOf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");

export function readPackageVersion() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  return String(pkg.version);
}

export function syncPackagingVersion() {
  const version = readPackageVersion();
  const changed = [];

  const snapPath = path.join(ROOT, "snap/snapcraft.yaml");
  const snap = readFileSync(snapPath, "utf8");
  const nextSnap = snap.replace(
    /^version:\s*['"][^'"]*['"]/m,
    `version: "${version}"`,
  );
  if (nextSnap !== snap) {
    writeFileSync(snapPath, nextSnap);
    changed.push("snap/snapcraft.yaml");
  }

  const metaPath = path.join(ROOT, METAINFO);
  const meta = readFileSync(metaPath, "utf8");
  if (!meta.includes(`<release version="${version}"`)) {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const nextMeta = meta.replace(
      /(<releases>\r?\n)/,
      `$1    <release version="${version}" date="${today}"/>${eolOf(meta)}`,
    );
    if (nextMeta !== meta) {
      writeFileSync(metaPath, nextMeta);
      changed.push(METAINFO);
    }
  }

  return { version, changed };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { version, changed } = syncPackagingVersion();
  console.log(
    changed.length
      ? `Empaquetado sincronizado a ${version}: ${changed.join(", ")}`
      : `Empaquetado ya en ${version}`,
  );
}
