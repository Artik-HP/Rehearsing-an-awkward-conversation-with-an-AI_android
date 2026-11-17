import { describe, expect, it } from "vitest";
import seeds from "../../src/data/seeds.json";
import { step, startState } from "../../src/domain/engine";
import { scenarios } from "../../src/domain/catalog";
import { buildScenario, seedSchema } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import { categories, difficulties, scenarioSchema } from "../../shared/types";
import type { Choice, Scenario } from "../../shared/types";
import { maxTurnsFor } from "../../shared/simulation";

const targets = (c: Choice) =>
  c.next === "$react" ? (c.options ?? []) : c.next === "$branch" ? ["calm", "guilt", "pressure"] : [c.next];
/** Детерминированный генератор случайных чисел для воспроизводимых прогонов. */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

describe("библиотека сценариев", () => {
  it("содержит не меньше 320 сценариев с уникальными id и названиями", () => {
    expect(scenarios.length).toBeGreaterThanOrEqual(320);
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
    expect(new Set(scenarios.map((s) => s.title)).size).toBe(scenarios.length);
  });
  it("распределена по категориям не меньше, чем требует ТЗ", () => {
    const need: Record<string, number> = {
      "Романтические отношения": 75,
      "Просьбы, отказы и границы": 45,
      "Врачи и медицина": 40,
      "Работа и карьера": 40,
      "Семья и родственники": 30,
      "Бизнес и фриланс": 25,
      "Бытовые ситуации": 10,
      "Друзья и соседи": 20,
      "Учёба": 10,
      "Родители и дети": 10,
      "Финансы и долги": 15,
    };
    for (const category of categories)
      expect(scenarios.filter((s) => s.category === category).length, category).toBeGreaterThanOrEqual(need[category]);
  });
  it("сохраняет все 21 идентификатор версии 1.0", () => {
    const legacy = [
      "refuse-favor", "salary", "overtime", "manager-conflict", "schedule", "resign", "return-goods",
      "refund", "unexpected-fee", "bad-service", "boundaries", "hurtful-behavior", "family-favor",
      "trust", "agreements", "lend-money", "invitation", "debt", "intrusive-talk", "majority", "criticism",
    ];
    for (const id of legacy) expect(scenarios.some((s) => s.id === id), id).toBe(true);
  });
  it("первый сценарий — исходный отказ с точными репликами", () => {
    const first = scenarios[0];
    expect(first.id).toBe("refuse-favor");
    expect(first.nodes.start.choices.length).toBeGreaterThanOrEqual(3);
    expect(first.nodes.start.choices[0].text).toMatch("Извини, но я не смогу тебе помочь с этим");
    expect(first.nodes.guilt.text).toMatch("Я же тебе столько раз помогал");
    expect(first.nodes.pressure.text).toMatch("Мне больше некого попросить");
  });
  it("отклоняет висячие переходы и $react без вариантов", () => {
    const value = structuredClone(scenarios[0]);
    value.nodes.start.choices[0].next = "missing";
    expect(scenarioSchema.safeParse(value).success).toBe(false);
    const noOptions = structuredClone(scenarios[0]);
    delete noOptions.nodes.calm.choices[0].options;
    expect(scenarioSchema.safeParse(noOptions).success).toBe(false);
    const deadEnd = structuredClone(scenarios[0]);
    deadEnd.nodes.followup.choices = [];
    expect(scenarioSchema.safeParse(deadEnd).success).toBe(false);
  });

  for (const seed of seeds as Seed[]) {
    describe(seed.id, () => {
      let scenario: Scenario;
      it("семя и граф проходят полную проверку схемы", () => {
        expect(seedSchema.safeParse(seed).success).toBe(true);
        scenario = buildScenario(seed);
        expect(scenarioSchema.safeParse(scenario).success).toBe(true);
      });
      it("нет недостижимых узлов, все переходы существуют, у финалов есть исход", () => {
        scenario ??= buildScenario(seed);
        const seen = new Set<string>([scenario.start]);
        const queue = [scenario.start];
        while (queue.length) {
          const node = scenario.nodes[queue.pop()!];
          for (const choice of node.choices)
            for (const t of targets(choice)) {
              expect(scenario.nodes[t], `${seed.id}: ${t}`).toBeDefined();
              if (!seen.has(t)) {
                seen.add(t);
                queue.push(t);
              }
            }
        }
        expect([...Object.keys(scenario.nodes)].filter((id) => !seen.has(id))).toEqual([]);
        for (const node of Object.values(scenario.nodes)) if (node.terminal) expect(node.outcome).toBeDefined();
      });
      it("содержательные и неповторяющиеся реплики", () => {
        const specific = [
          seed.opening, ...seed.openings, seed.calm, seed.guilt, seed.pressure, seed.example, seed.hidden,
          seed.objection, seed.memory, seed.twist, seed.partial, seed.firm, seed.compromise, seed.close,
        ];
        expect(new Set(specific).size, "повторяющиеся реплики").toBe(specific.length);
        for (const line of specific) {
          expect(line.length).toBeGreaterThan(3);
          expect(line).not.toMatch(/TODO|xxx|lorem|\{\{|undefined/i);
        }
        expect(seed.context.length).toBeGreaterThan(40);
      });
      it("каждый прогон завершается без тупиков и бесконечных циклов", () => {
        scenario ??= buildScenario(seed);
        for (const difficulty of difficulties)
          for (let run = 0; run < 6; run++) {
            const random = rng(run * 97 + difficulty.length * 13 + seed.id.length);
            let state = startState(scenario, { difficulty });
            let turns = 0;
            let terminal = false;
            while (!terminal) {
              const node = scenario.nodes[state.nodeId];
              const free = random() < 0.25;
              const choice = node.choices[Math.floor(random() * node.choices.length)];
              const result = step(
                scenario,
                state,
                free ? { text: "Мне важно сказать прямо, что я не согласен." } : { text: choice.text, choice },
                { difficulty, branch: "auto", twists: true, random },
              );
              state = result;
              terminal = result.terminal;
              turns++;
              expect(turns, `${seed.id} ${difficulty}`).toBeLessThanOrEqual(maxTurnsFor(difficulty) + 6);
            }
          }
      });
    });
  }
});

describe("медицинские сценарии", () => {
  const medical = scenarios.filter((s) => s.category === "Врачи и медицина");
  it("помечены как медицинские и не подсказывают менять лечение самостоятельно", () => {
    const unsafe = /(увеличьте|уменьшите|снизьте|прекратите|бросьте|отмените)\s+(себе\s+)?(дозу|приём|прием|лечение|препарат)|сам(остоятельно)?\s+(отменю|отменить|изменю|снижу|уменьшу)/i;
    for (const s of medical) {
      expect(s.safety).toBe("medical");
      for (const node of Object.values(s.nodes)) {
        expect(node.text, s.id).not.toMatch(/\d+\s?(мг|мл|таблет(ки|ок) в день)/i);
        for (const choice of node.choices) expect(choice.text, s.id).not.toMatch(unsafe);
      }
    }
  });
  it("сценарий об ухудшении состояния прямо поднимает тему безопасности", () => {
    const worse = medical.find((s) => s.id === "doctor-psychiatrist-worse")!;
    expect(worse.nodes.hidden.text).toMatch(/вред/);
  });
});
