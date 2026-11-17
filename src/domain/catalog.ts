import seeds from "../data/seeds.json";
import { v3Library } from "../data/v3";
import { buildScenario } from "../../shared/graph";
import type { Seed } from "../../shared/graph";
import { v3ToScenario } from "../../shared/scenario-v3";
import type { Scenario } from "../../shared/types";

/** Сохраняем порядок старой библиотеки и добавляем авторские V3 после неё. */
export const scenarios: Scenario[] = [
  ...(seeds as Seed[]).map((seed) => buildScenario(seed, {}, false)),
  ...v3Library.map((scenario) => v3ToScenario(scenario, false)),
];
export const findScenario = (id: string) => scenarios.find((scenario) => scenario.id === id);
