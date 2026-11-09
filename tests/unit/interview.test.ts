import { describe, expect, it } from "vitest";
import { interviewScenario, pickFocus, portfolioQuestions } from "../../src/domain/interview";
import type { InterviewSetup } from "../../src/domain/interview";

const base: InterviewSetup = {
  position: "Backend Developer",
  skills: "Node.js, PostgreSQL, Telegram-боты, деплой на VPS",
  experience: ["Личные проекты", "Фриланс"],
  education: "Нет высшего образования",
  want: "Получить предложение работы",
  employer: "Скептичный",
  interviewer: "HR-рекрутер",
  kind: "standard",
};
describe("6.0: собеседования без диплома", () => {
  it("правила честности и возможный отказ — в условиях сцены", () => {
    const { scenario } = interviewScenario(base);
    expect(scenario?.category).toBe("Работа и карьера");
    expect(scenario?.context).toMatch(/нет профильного диплома/);
    expect(scenario?.context).toMatch(/Может пригласить .* или отказать/);
    expect(scenario?.context).toMatch(/не должен выдумывать опыт/);
    expect(scenario?.setup?.mode).toBe("interview");
  });
  it("обязательный диплом: решение может не измениться", () => {
    expect(interviewScenario({ ...base, diplomaRequired: true }).scenario?.context).toMatch(/может не изменить решение/);
  });
  it("регулируемая профессия объясняется как ограничение", () => {
    const r = interviewScenario({ ...base, position: "Другая профессия", positionOther: "Медсестра" });
    expect(r.scenario?.context).toMatch(/регулируемая профессия/);
  });
  it("строгое собеседование меняет вопросы от попытки к попытке", () => {
    const seq = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const a = interviewScenario({ ...base, kind: "strict" }, seq(1)).scenario?.setup?.focus;
    const b = interviewScenario({ ...base, kind: "strict" }, seq(7)).scenario?.setup?.focus;
    expect(a).toBeDefined();
    expect(a).not.toBe(b);
  });
  it("техническое интервью: уровень, темы и предупреждение о предварительной оценке", () => {
    const r = interviewScenario({ ...base, kind: "technical", techLevel: "Middle", topics: ["Node.js", "Docker", "SQL и PostgreSQL"] });
    expect(r.scenario?.persona).toBe("tech-interviewer");
    expect(r.scenario?.context).toMatch(/уровня Middle/);
    expect(r.scenario?.context).toMatch(/предварительная/);
  });
  it("без описания навыков не стартует", () => {
    expect(interviewScenario({ ...base, skills: "код" }).error).toBeDefined();
  });
  it("выбор вопросов не повторяет один вопрос дважды", () => {
    const got = pickFocus(portfolioQuestions, 4);
    expect(new Set(got).size).toBe(4);
  });
});
