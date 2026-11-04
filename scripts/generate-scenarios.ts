/**
 * Проверяет и собирает встроенную библиотеку из авторских семян.
 * Запуск: npm run scenarios
 *
 * В приложение попадает компактный src/data/seeds.json (~0,4 МБ), а графы
 * строятся на устройстве функцией buildScenario. Здесь каждое семя
 * проходит полную проверку схемы, чтобы ошибка не попала в сборку.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { buildScenario } from "../shared/graph";
import { allSeeds } from "./seeds";

const ids = new Set<string>();
for (const seed of allSeeds) {
  if (ids.has(seed.id)) throw new Error(`Повторяющийся id: ${seed.id}`);
  ids.add(seed.id);
  try {
    buildScenario(seed);
  } catch (error) {
    throw new Error(`Сценарий ${seed.id} не прошёл проверку: ${String(error)}`);
  }
}
// Первым идёт «Начните здесь».
const ordered = [...allSeeds].sort((a, b) =>
  a.id === "refuse-favor" ? -1 : b.id === "refuse-favor" ? 1 : 0,
);
await mkdir(new URL("../src/data/", import.meta.url), { recursive: true });
await writeFile(
  new URL("../src/data/seeds.json", import.meta.url),
  JSON.stringify(ordered) + "\n",
);
const byCategory = ordered.reduce<Record<string, number>>((acc, s) => {
  acc[s.category] = (acc[s.category] ?? 0) + 1;
  return acc;
}, {});
console.log(`Проверено и записано сценариев: ${ordered.length}`);
console.table(byCategory);
