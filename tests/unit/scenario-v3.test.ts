import { describe, expect, it } from "vitest";
import {
  crossCheckV3,
  legacyToV3View,
  scenarioV3Schema,
  similarity,
  v3Extras,
  v3ToScenario,
  validateV3,
} from "../../shared/scenario-v3";
import type { ScenarioV3 } from "../../shared/scenario-v3";
import { v3Library } from "../../src/data/v3";
import { partnerCancelledWeekend as ref } from "../../src/data/v3/partner-cancelled-weekend";
import { startState, step } from "../../src/domain/engine";
import { scenarios } from "../../src/domain/catalog";
import { difficulties, scenarioSchema } from "../../shared/types";
import { maxTurnsFor } from "../../shared/simulation";

const clone = (): ScenarioV3 => structuredClone(ref);
const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

describe("ScenarioV3: библиотека", () => {
  it("каждый сценарий проходит структурную проверку без предупреждений", () => {
    for (const s of v3Library) {
      const report = validateV3(s);
      expect(report.errors, s.id).toEqual([]);
      expect(report.warnings, s.id).toEqual([]);
      expect(report.stats.openingIntents).toBe(5);
      expect(report.stats.branches).toBeGreaterThanOrEqual(3);
      expect(report.stats.reachableOutcomes).toBeGreaterThanOrEqual(3);
    }
  });
  it("идентификаторы не пересекаются со старой библиотекой", () => {
    const old = new Set(scenarios.filter((s) => !v3Extras(s)).map((s) => s.id));
    for (const s of v3Library) expect(old.has(s.id), s.id).toBe(false);
  });
  it("эталон подключён к играемой библиотеке", () => {
    const played = scenarios.find((s) => s.id === ref.id);
    expect(played).toBeDefined();
    expect(v3Extras(played!)?.mistakes.length).toBeGreaterThanOrEqual(3);
  });
});

describe("ScenarioV3: валидатор ловит нарушения", () => {
  const errorsOf = (mutate: (s: ScenarioV3) => void) => {
    const s = clone();
    mutate(s);
    return validateV3(s).errors.join("\n");
  };
  it("битая ссылка", () => {
    expect(errorsOf((s) => (s.nodes.calm.choices[0].next = "nowhere"))).toMatch(/nowhere/);
  });
  it("зарезервированный узел start", () => {
    expect(errorsOf((s) => (s.nodes.start = { text: "x", choices: [] }))).toMatch(/start/);
  });
  it("нет обязательного узла guilt", () => {
    expect(
      errorsOf((s) => {
        delete (s.nodes as Record<string, unknown>).guilt;
        s.openings.forEach((o) => (o.next = o.next.filter((n) => n !== "guilt").length ? o.next.filter((n) => n !== "guilt") : ["calm"]));
      }),
    ).toMatch(/guilt/);
  });
  it("недостижимая ветка и висящий узел", () => {
    const text = errorsOf((s) => {
      s.nodes.island = { text: "Остров без входа.", choices: [{ text: "Ну", skill: "clear", next: "pause-end" }] };
      s.branches.push({ id: "island", title: "Остров", description: "Нет входа", entry: "island" });
    });
    expect(text).toMatch(/island/);
  });
  it("цикл без выхода", () => {
    expect(
      errorsOf((s) => {
        s.nodes.loop = { text: "Опять по кругу.", choices: [{ text: "И снова", skill: "clear", next: "loop" }] };
        s.nodes.calm.choices[0].next = "loop";
      }),
    ).not.toBe("");
  });
  it("одинаковые стартовые намерения", () => {
    expect(errorsOf((s) => (s.openings[1].intent = "direct"))).toMatch(/намерен|intent/i);
  });
  it("почти одинаковые стартовые фразы", () => {
    expect(errorsOf((s) => (s.openings[1].text = s.openings[0].text + " Правда."))).not.toBe("");
  });
  it("исход не совпадает с концовкой", () => {
    expect(errorsOf((s) => (s.outcomes[0].outcome = "conceded"))).not.toBe("");
  });
  it("повтор с терминального узла", () => {
    expect(errorsOf((s) => (s.retraining.repeatFrom = ["agreement-end"]))).toMatch(/agreement-end/);
  });
  it("проверяет факт на всех путях, в том числе через альтернативную реакцию", () => {
    const scenario = clone();
    scenario.nodes.calm.reveals = ["schedule"];
    scenario.nodes["pause-end"].requires = ["schedule"];
    expect(validateV3(scenario).errors.join(" ")).toContain("факт «schedule» известен не на всех путях");
    scenario.background.knownFacts = ["schedule"];
    expect(validateV3(scenario).errors).toEqual([]);
  });
  it("лишние поля отклоняются строгой схемой", () => {
    expect(scenarioV3Schema.safeParse({ ...clone(), extra: 1 }).success).toBe(false);
  });
});

describe("ScenarioV3: эвристики — только предупреждения", () => {
  it("медицинская дозировка в реплике", () => {
    const s = clone();
    s.nodes.calm.text = "Давай увеличим дозу до 80 мг, и всё пройдёт.";
    const report = validateV3(s);
    expect(report.ok).toBe(true);
    expect(report.warnings.join("\n")).toMatch(/медицин|доз/i);
  });
  it("скрытый интерес, раскрытый в видимой цели собеседника", () => {
    const s = clone();
    s.roles.counterpart.goal = "Не подвести руководителя в период сокращений.";
    const report = validateV3(s);
    expect(report.ok).toBe(true);
    expect(report.warnings.join(" | ")).toMatch(/скрытый интерес/);
  });
  it("коэффициент похожести симметричен и в пределах [0, 1]", () => {
    const a = "Мне важно сохранить нашу субботу";
    const b = "Суббота для меня важна";
    expect(similarity(a, b)).toBe(similarity(b, a));
    expect(similarity(a, a)).toBe(1);
    expect(similarity(a, "")).toBe(0);
  });
});

describe("ScenarioV3: адаптеры", () => {
  const played = v3ToScenario(ref);
  it("даёт совместимый Scenario v2 с пятью стартовыми фразами", () => {
    expect(scenarioSchema.safeParse(played).success).toBe(true);
    expect(played.start).toBe("start");
    expect(played.nodes.start.choices).toHaveLength(5);
    for (const node of Object.values(played.nodes)) if (!node.choices.length) expect(node.terminal && node.outcome).toBeTruthy();
  });
  it("переживает JSON-сериализацию (сохранение попытки)", () => {
    const back = scenarioSchema.parse(JSON.parse(JSON.stringify(played)));
    expect(v3Extras(back)?.retraining.repeatFrom).toEqual(ref.retraining.repeatFrom);
  });
  it("V3-представление сценария берёт поля автора", () => {
    const view = legacyToV3View(played);
    expect(view.derived).toBe(false);
    expect(view.openings.map((o) => o.intent)).toEqual(ref.openings.map((o) => o.intent));
    expect(view.mistakes).toHaveLength(ref.mistakes.length);
  });
  it("старый сценарий показывается как выведенный, без дорисовки фраз", () => {
    const old = scenarios.find((s) => !v3Extras(s))!;
    const view = legacyToV3View(old);
    expect(view.derived).toBe(true);
    expect(view.openings).toHaveLength(old.nodes[old.start].choices.length);
    expect(view.mistakes).toEqual([]);
    // Адаптер только читает: исходный объект не меняется.
    expect(JSON.stringify(old)).toBe(JSON.stringify(scenarios.find((s) => s.id === old.id)));
  });
});

describe.each(v3Library.map((s) => [s.id, s] as const))("ScenarioV3: прогоны движком — %s", (_id, source) => {
  const played = v3ToScenario(source);
  it("каждый прогон завершается, разные исходы достижимы", () => {
    const reached = new Set<string>();
    for (const difficulty of difficulties)
      for (let run = 0; run < 40; run++) {
        const random = rng(run * 131 + difficulty.length * 17 + 1);
        let state = startState(played, { difficulty });
        let turns = 0;
        for (;;) {
          const node = played.nodes[state.nodeId];
          const free = random() < 0.2;
          const choice = node.choices[Math.floor(random() * node.choices.length)];
          const result = step(played, state, free ? { text: "Мне важно, чтобы мы договорились заранее." } : { text: choice.text, choice }, {
            difficulty,
            branch: "auto",
            twists: true,
            random,
          });
          state = result;
          turns++;
          expect(turns, difficulty).toBeLessThanOrEqual(maxTurnsFor(difficulty) + 6);
          if (result.terminal) {
            reached.add(played.nodes[result.nodeId].outcome!);
            break;
          }
        }
      }
    expect(reached.size).toBeGreaterThanOrEqual(3);
  });
  it("повторная тренировка стартует с указанных узлов", () => {
    for (const id of source.retraining.repeatFrom) {
      const state = { ...startState(played, { difficulty: "medium" }), nodeId: id };
      const node = played.nodes[id];
      const result = step(played, state, { text: node.choices[0].text, choice: node.choices[0] }, { difficulty: "medium", branch: "auto", twists: false });
      expect(played.nodes[result.nodeId]).toBeDefined();
    }
  });
  it("в репликах нет заглушек, а партнёру не говорят «вы»", () => {
    for (const node of Object.values(played.nodes)) {
      expect(node.text).not.toMatch(/TODO|xxx|lorem|\{\{|undefined/i);
      // «Вы» к партнёру — ошибка только в романтической категории; с банком или коллектором «вы» уместно.
      if (source.category === "Романтические отношения")
        for (const c of node.choices) expect(c.text).not.toMatch(/(^|\s)(вы|вам|вас|ваш\p{L}*)(?=\s|[,.!?…]|$)/iu);
    }
  });
});

describe("ScenarioV3: партия как целое", () => {
  it("нет повторов реплик между сценариями и со старой библиотекой", () => {
    expect(crossCheckV3(v3Library, scenarios.filter((s) => !v3Extras(s)))).toEqual([]);
  });
  it("межсценарная проверка ловит сценарий-копию с подменой слов", () => {
    const copy = structuredClone(ref);
    copy.id = "partner-v3-copy";
    copy.title = "Копия эталона";
    expect(crossCheckV3([ref, copy]).length).toBeGreaterThan(0);
  });
  it("персонажи разнообразны внутри категории, стартовые реплики собеседника не повторяются", () => {
    // 25 персонажей на сотни сценариев: в категории персонаж — не чаще, чем в каждом пятом сценарии.
    const byCategory = new Map<string, string[]>();
    for (const s of v3Library) byCategory.set(s.category, [...(byCategory.get(s.category) ?? []), s.persona]);
    for (const [category, list] of byCategory) {
      const limit = Math.max(1, Math.ceil(list.length / 5));
      for (const p of new Set(list)) expect(list.filter((x) => x === p).length, category + ": " + p).toBeLessThanOrEqual(limit);
    }
    expect(new Set(v3Library.map((s) => s.opener)).size).toBe(v3Library.length);
  });
});
