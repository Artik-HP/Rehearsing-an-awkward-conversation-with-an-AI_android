/** 3.0 §25: отчёт SCENARIO_QUALITY.md по карточкам качества сценариев V3. Запуск: npx tsx scripts/v3-quality.ts */
import fs from "node:fs";
import { crossCheckV3, qualityCard, qualityCriteria } from "../shared/scenario-v3";
import { v3Library } from "../src/data/v3";
import { scenarios } from "../src/domain/catalog";

const cross = crossCheckV3(v3Library, scenarios.filter((s) => !s.v3));
const icon = { pass: "✓", warn: "⚠", expert: "эксп." } as const;
const keys = Object.keys(qualityCriteria) as (keyof typeof qualityCriteria)[];
const cards = v3Library.map((s) => qualityCard(s, cross));
const lines = [
  "# Качество сценариев V3 (автоматическая карточка)",
  "",
  "Создано `npx tsx scripts/v3-quality.ts`. ✓ — автоматический признак не нашёл проблем; ⚠ — нашёл; «эксп.» — критерий нельзя проверить кодом, нужна экспертная проверка. Автоматические отметки помогают искать проблемы и не доказывают качество.",
  "",
  `| Сценарий | ${keys.map((k) => qualityCriteria[k]).join(" | ")} |`,
  `|---|${keys.map(() => "---").join("|")}|`,
  ...cards.map((c) => `| ${c.id} | ${keys.map((k) => icon[c.marks[k].mark]).join(" | ")} |`),
  "",
  "## Замечания",
  "",
  ...cards.flatMap((c) => keys.filter((k) => c.marks[k].mark === "warn").map((k) => `- ${c.id} · ${qualityCriteria[k]}: ${c.marks[k].note}`)),
  "",
];
fs.writeFileSync("SCENARIO_QUALITY.md", lines.join("\n"));
const warns = cards.reduce((n, c) => n + keys.filter((k) => c.marks[k].mark === "warn").length, 0);
console.log(`Карточек: ${cards.length}, предупреждений: ${warns}`);
