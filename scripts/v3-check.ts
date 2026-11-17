/**
 * Проверка авторских сценариев V3: структура, эвристики и межсценарные повторы.
 * Запуск: npx tsx scripts/v3-check.ts. Ненулевой код выхода — есть ошибки или предупреждения.
 */
import { crossCheckV3, validateV3 } from "../shared/scenario-v3";
import { v3Library } from "../src/data/v3";
import { scenarios } from "../src/domain/catalog";

let problems = 0;
for (const s of v3Library) {
  const r = validateV3(s);
  console.log(`${r.ok && !r.warnings.length ? "OK  " : "FAIL"} ${s.id} ${JSON.stringify(r.stats)}`);
  for (const e of r.errors) console.log("  ошибка:", e);
  for (const w of r.warnings) console.log("  предупреждение:", w);
  problems += r.errors.length + r.warnings.length;
}
const cross = crossCheckV3(v3Library, scenarios.filter((s) => !s.v3));
for (const c of cross) console.log("  межсценарно:", c);
problems += cross.length;
console.log(`Сценариев V3: ${v3Library.length}, замечаний: ${problems}`);
process.exitCode = problems ? 1 : 0;
