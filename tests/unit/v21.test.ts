import { describe, expect, it } from "vitest";
import { findScenario, scenarios, startState, step } from "../../src/domain/engine";
import {
  judgeDrill,
  keptPosition,
  pickDrill,
  reverseReflection,
  reverseScript,
  stressSequence,
  stressSummary,
} from "../../src/domain/drills";
import { financePlan, financeScenario, refusalScenario, levelForPushiness } from "../../src/domain/modes";
import { allowTwist, chooseReaction, initialState } from "../../shared/simulation";
import { parseOutput } from "../../shared/ai-schemas";
import { systemPrompt } from "../../shared/gateway";
import { aiModes, aiRequestSchema, scenarioSchema } from "../../shared/types";

const fixed = (v: number) => () => v;

describe("новые развилки графа", () => {
  it("каждый сценарий содержит узлы ухода от темы, ультиматума, смягчения и проверки", () => {
    for (const s of scenarios.filter((x) => x.version === 2))
      for (const id of ["deflect", "ultimatum", "warm", "doubt"]) expect(s.nodes[id], `${s.id}:${id}`).toBeDefined();
  });
  it("избегающий собеседник чаще уходит от темы, готовый к компромиссу — смягчается", () => {
    const base = { visits: {}, turn: 2, maxTurns: 12, twistsEnabled: false, random: fixed(0.5), difficulty: "medium" as const };
    const avoid = chooseReaction(
      [
        { id: "deflect", kind: "deflect" },
        { id: "objection", kind: "objection" },
      ],
      { ...base, persona: "avoidant", state: { ...initialState("avoidant"), engagement: 20, threat: 60 } },
    );
    expect(avoid).toBe("deflect");
    const warm = chooseReaction(
      [
        { id: "warm", kind: "warm" },
        { id: "escalate", kind: "escalate" },
      ],
      { ...base, persona: "compromiser", state: { ...initialState("compromiser"), trust: 80, openness: 80, irritation: 5 } },
    );
    expect(warm).toBe("warm");
  });
  it("в разговоре можно дойти до ультиматума и ответить на него без уступки", () => {
    const s = findScenario("refuse-favor")!;
    const ultimatum = s.nodes.ultimatum;
    expect(ultimatum.choices.some((c) => c.skill === "boundary")).toBe(true);
    const state = { ...startState(s, { difficulty: "hard" }), nodeId: "ultimatum" };
    const result = step(s, state, { text: ultimatum.choices[0].text, choice: ultimatum.choices[0] }, {
      difficulty: "hard",
      branch: "auto",
      twists: true,
      random: fixed(0.5),
    });
    expect(["warm", "no-deal", "partial", "followup"]).toContain(result.nodeId);
  });
});

describe("правило неожиданных поворотов в ИИ-режиме", () => {
  const ctx = { level: 4, turn: 3, used: 0, lastWasTwist: false, state: initialState("persistent", "hard") };
  it("не разрешает поворот на низких уровнях, в первом ходе и сразу после другого", () => {
    expect(allowTwist({ ...ctx, level: 2, random: fixed(0) })).toBe(false);
    expect(allowTwist({ ...ctx, turn: 1, random: fixed(0) })).toBe(false);
    expect(allowTwist({ ...ctx, lastWasTwist: true, random: fixed(0) })).toBe(false);
    expect(allowTwist({ ...ctx, used: 1, random: fixed(0) })).toBe(false);
    expect(allowTwist({ ...ctx, level: 5, used: 1, random: fixed(0) })).toBe(true);
  });
  it("реже поворачивает, когда собеседник на грани, но никогда не до нуля", () => {
    const calm = { ...ctx.state, irritation: 20, threat: 20, engagement: 90, certainty: 80 };
    const heated = { ...ctx.state, irritation: 98, threat: 98, engagement: 20, certainty: 30 };
    expect(allowTwist({ ...ctx, state: calm, random: fixed(0.45) })).toBe(true);
    expect(allowTwist({ ...ctx, state: heated, random: fixed(0.45) })).toBe(false);
    expect(allowTwist({ ...ctx, level: 5, state: heated, random: fixed(0.14) })).toBe(true);
  });
});

describe("короткие тренировки", () => {
  it("микротренировка выбирает реплику нужного типа и даёт объяснимую обратную связь", () => {
    const drill = pickDrill({ kind: "guilt", category: "Учёба" }, fixed(0.1));
    expect(drill.kind).toBe("guilt");
    expect(drill.scenario.category).toBe("Учёба");
    const good = judgeDrill(drill, "Я понимаю, что тебе обидно. Мой ответ остаётся прежним.");
    expect(good.notes.some((n) => n.tone === "good")).toBe(true);
    expect(keptPosition(good)).toBe(true);
    const weak = judgeDrill(drill, "Ладно, как скажешь.");
    expect(keptPosition(weak)).toBe(false);
    expect(good.examples.length).toBeGreaterThan(0);
  });
  it("стресс-тест — пять разных видов давления и честный итог", () => {
    const seq = stressSequence(scenarios[0]);
    expect(seq.map((d) => d.kind)).toEqual(["guilt", "pressure", "objection", "doubt", "ultimatum"]);
    const results = seq.map((d, i) => judgeDrill(d, i < 4 ? "Нет, мой ответ не изменится." : "Ладно, как скажешь."));
    const summary = stressSummary(results);
    expect(summary.kept).toBe(4);
    expect(summary.lines[0]).toContain("4 из 5");
  });
  it("смена ролей даёт реплики второй стороны и раскрывает цель собеседника", () => {
    const s = findScenario("salary")!;
    expect(reverseScript(s).length).toBeGreaterThanOrEqual(3);
    expect(reverseReflection(s).counterpartGoal).toBe(s.counterpartGoal);
  });
});

describe("режимы «Деньги» и «Сказать нет»", () => {
  it("финансовый режим подставляет сумму, срок и минимум в разговор и план", () => {
    const setup = { subject: "Вернуть долг", amount: "40 000 ₽", deadline: "до 1 декабря", desired: "вернуть всю сумму", minimum: "тремя платежами", facts: "перевод 12 марта" };
    const s = financeScenario(setup);
    expect(scenarioSchema.safeParse(s).success).toBe(true);
    expect(s.context).toContain("40 000 ₽");
    expect(s.nodes.clarify.choices[0].text).toContain("перевод 12 марта");
    const plan = financePlan(setup, [], s);
    expect(plan).toContain("тремя платежами");
    expect(plan).toContain("письменно");
  });
  it("отказ строится вокруг собственной просьбы пользователя и учитывает настойчивость", () => {
    const s = refusalScenario({ asker: "Руководитель", request: "выйти в субботу без оплаты", pushiness: 5, alternative: "", privateReasons: true });
    expect(scenarioSchema.safeParse(s).success).toBe(true);
    expect(s.nodes.start.text).toContain("выйти в субботу без оплаты");
    expect(s.nodes.start.text).toMatch(/вы/);
    expect(s.persona).toBe("persistent");
    expect(s.goal).toContain("без объяснения личных причин");
    expect(levelForPushiness(5)).toBe("extreme");
    const informal = refusalScenario({ asker: "Друг или подруга", request: "одолжить машину", pushiness: 1, alternative: "подвезти до вокзала", privateReasons: false });
    expect(informal.nodes.followup.choices.find((c) => c.skill === "compromise")?.text).toContain("подвезти до вокзала");
  });
  it("сценарий с наркологом учит честному описанию симптомов, а не требованию доз", () => {
    const s = findScenario("doctor-ost-dose-review")!;
    expect(s.safety).toBe("medical");
    expect(s.nodes.clarify.choices[0].text).toMatch(/симптом|ломота|потливость/);
    expect(JSON.stringify(s)).not.toMatch(/\d+\s?мг/);
    expect(s.nodes.followup.choices.some((c) => /дневник|анализ/.test(c.text))).toBe(true);
  });
});

describe("новые ИИ-модули", () => {
  const request = aiRequestSchema.parse({
    mode: "suggest",
    consent: true,
    difficulty: "medium",
    style: "neutral",
    situation: "Отказ знакомому",
    goal: "Отказать",
    messages: [{ role: "user", content: "Предложи варианты" }],
    sessionId: "c75dd808-276b-4c04-b7e8-3d62486c2a8f",
  });
  it("у всех девяти модулей разные промпты с общими правилами безопасности", () => {
    const prompts = aiModes.map((mode) => systemPrompt({ ...request, mode }));
    expect(aiModes.length).toBe(10);
    expect(new Set(prompts.filter((_, i) => aiModes[i] !== "alternatives")).size).toBe(aiModes.length - 1);
    for (const p of prompts) expect(p).toContain("Никаких угроз");
    expect(systemPrompt(request)).toContain("преувеличения симптомов");
  });
  it("проверяет форматы подсказок, идей и реплик для тренировки", () => {
    expect(parseOutput("suggest", '{"options":[{"text":"Нет.","style":"ясно","why":"коротко"},{"text":"Понимаю, и всё же нет.","style":"эмпатично","why":"мягко"}]}').ok).toBe(true);
    expect(parseOutput("suggest", '{"options":[{"text":"Нет.","style":"агрессивно","why":"x"}]}').ok).toBe(false);
    expect(parseOutput("ideas", '{"ideas":[{"title":"Соседи","description":"Шум ночью.","category":"Друзья и соседи","persona":"emotional"}]}').ok).toBe(true);
    expect(parseOutput("drill", '{"line":"Ты точно уверен?","kind":"doubt","hint":"Спокойно повторите позицию"}').ok).toBe(true);
    expect(parseOutput("drill", '{"line":"…","kind":"insult","hint":"x"}').ok).toBe(false);
  });
});
