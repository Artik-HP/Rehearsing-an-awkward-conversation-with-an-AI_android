import { describe, expect, it } from "vitest";
import { bossScenario, doctorMemo, doctorScenario, negotiationPlan } from "../../src/domain/modes";

describe("3.0 §16–17: подготовка к приёму и переговорная позиция", () => {
  it("памятка к врачу содержит симптомы, длительность и опасения", () => {
    const setup = {
      specialty: "Терапевт",
      reason: "Непонятный диагноз",
      complaint: "Головная боль",
      wants: "Понять причину",
      questions: ["Нужны ли анализы?"],
      symptoms: "Болит по утрам около трёх недель",
      concerns: "Боюсь, что это давление",
      hardness: 3,
    };
    const scenario = doctorScenario(setup);
    expect(scenario.setup?.symptoms).toMatch(/трёх недель/);
    const memo = doctorMemo(setup, [], scenario);
    expect(memo).toMatch(/Симптомы и сколько длятся: Болит по утрам около трёх недель/);
    expect(memo).toMatch(/Что меня беспокоит: Боюсь, что это давление/);
  });
  it("старая форма без новых полей по-прежнему работает", () => {
    const setup = { specialty: "Терапевт", reason: "Непонятный диагноз", complaint: "", wants: "", questions: [], hardness: 3 };
    expect(doctorMemo(setup, [], doctorScenario(setup))).toMatch(/когда началось/);
  });
  it("план переговоров содержит доказательства и альтернативу", () => {
    const setup = {
      position: "Аналитик",
      bossType: "Строгий",
      subject: "Повышение зарплаты",
      achievements: "Сократил отчётность на 30%",
      desired: "+15%",
      minimum: "+8%",
      concessions: "Взять наставничество",
      risks: "Нет бюджета",
      tactics: ["Нет бюджета"],
      evidence: "Письмо директора с благодарностью",
      alternative: "Искать предложения на рынке",
    };
    const plan = negotiationPlan(setup, [], bossScenario(setup));
    expect(plan).toMatch(/Доказательства: Письмо директора/);
    expect(plan).toMatch(/Альтернатива, если не договоримся: Искать предложения/);
  });
});
