#!/usr/bin/env node
/**
 * Exporta una bóveda demo sembrada a JSON para el backend demo del navegador.
 *
 * Uso:
 *   node .agents/skills/datos-de-prueba/scripts/export-demo-json.mjs [bóveda] [destino]
 *
 * Bóveda por defecto: <tmp>/study-planner-demo-vault
 * Destino por defecto: src/dev/demo-vault.json
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));

function findRepoRoot(start) {
  let dir = start;
  for (;;) {
    if (
      existsSync(join(dir, "package.json")) &&
      existsSync(join(dir, "crates"))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error("No se encontró la raíz del repositorio.");
    }
    dir = parent;
  }
}

const repoRoot = findRepoRoot(scriptDir);
const vaultArg = process.argv[2];
const targetArg = process.argv[3];
const vaultRoot = resolve(
  vaultArg ?? join(tmpdir(), "study-planner-demo-vault"),
);
const databasePath = join(vaultRoot, "omega", "study-planner.db");
const target = resolve(
  targetArg ?? join(repoRoot, "src", "dev", "demo-vault.json"),
);

if (!existsSync(databasePath)) {
  console.error(`No existe la bóveda demo: ${databasePath}`);
  console.error(
    "Sembrala antes con seed-demo-vault.mjs o pasá la ruta de una bóveda.",
  );
  process.exit(1);
}

const TABLES = [
  "academic_year",
  "term",
  "subject",
  "rotation_config",
  "holiday",
  "class_slot",
  "class_exception",
  "attendance_record",
  "exam",
  "topic",
  "exam_topic",
  "grade_scale",
  "grade_category",
  "grade_entry",
  "task",
  "tag",
  "task_tag",
  "saved_filter",
  "self_assessment",
  "strength_override",
  "review_item",
  "study_session",
  "note",
  "study_cycle",
  "study_plan_subject",
];

const db = new DatabaseSync(databasePath, { readOnly: true });
const data = {};
for (const table of TABLES) {
  data[table] = db
    .prepare(`SELECT * FROM ${table}`)
    .all()
    .map((row) => ({ ...row }));
}
const vaultId = db
  .prepare("SELECT value FROM app_meta WHERE key = 'vault_id'")
  .get();
db.close();

data.meta = {
  vaultId: vaultId?.value ?? null,
  exportedAt: new Date().toISOString(),
};

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Fixture demo escrito en: ${target}`);
