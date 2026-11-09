import { describe, expect, it } from "vitest";
import { partnerScenario } from "../../src/domain/modes";

describe("4.0 §4: симулятор конфликта в отношениях", () => {
  it("причина, позиции, история, опасения и стиль попадают в сценарий", () => {
    const { scenario } = partnerScenario({
      type: "Ссора",
      reaction: "Обижается",
      goal: "Помириться",
      cause: "Я снова задержался и не предупредил",
      myView: "Я был на важной встрече",
      theirView: "Ей обидно, что я не написал ни слова",
      before: "Месяц назад обещал предупреждать. Неделю назад тоже опоздал.",
      fears: "Что снова поссоримся",
      style: "Признать свою часть ответственности",
    });
    expect(scenario.context).toMatch(/Причина ссоры: Я снова задержался/);
    expect(scenario.context).toMatch(/Известная пользователю позиция партнёра/);
    expect(scenario.counterpartGoal).toBe("Ей обидно, что я не написал ни слова");
    expect(scenario.memory).toEqual(["Месяц назад обещал предупреждать", "Неделю назад тоже опоздал"]);
    expect(scenario.skillsFocus).toEqual(["apology", "empathy"]);
    expect(scenario.setup?.fears).toBe("Что снова поссоримся");
  });
  it("без новых полей работает как прежде", () => {
    const { scenario } = partnerScenario({ type: "Ссора", reaction: "Обижается", goal: "Помириться" });
    expect(scenario.context).not.toMatch(/Причина ссоры/);
    expect(scenario.setup?.style).toBeUndefined();
  });
});
