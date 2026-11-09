/** 5.1 §21: USER_GUIDE.md из тех же статей, что раздел «Справка» в приложении. Запуск: npx tsx scripts/user-guide.ts */
import fs from "node:fs";
import { guide, helpEntries } from "../src/help/entries";

const lines = [
  "# Руководство пользователя",
  "",
  "Этот файл создаётся из тех же текстов, что раздел «Справка» в приложении (`src/help/entries.ts`), поэтому они не расходятся.",
  "",
];
for (const g of guide) {
  lines.push(`## ${g.title}`, "", ...g.body.map((b) => (/^\d+\./.test(b) ? b : `${b}`)), "", `**Проще:** ${g.simple}`, "");
}
lines.push("## Подсказки ⓘ", "", "| Подсказка | Что объясняет |", "|---|---|", ...helpEntries.map((e) => `| ${e.title} | ${e.description} |`), "");
fs.writeFileSync("USER_GUIDE.md", lines.join("\n"));
console.log(`USER_GUIDE.md: ${guide.length} разделов, ${helpEntries.length} подсказок`);
