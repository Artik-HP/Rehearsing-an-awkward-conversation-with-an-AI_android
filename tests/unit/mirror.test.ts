import { describe, expect, it } from "vitest";
import { mirrorHabits, turningPoints } from "../../shared/mirror";
import { initialState } from "../../shared/simulation";
import type { Message } from "../../shared/types";

const u = (content: string, state?: Message["state"]): Message => ({ role: "user", content, ...(state ? { state } : {}) });
const a = (content: string, state?: Message["state"]): Message => ({ role: "assistant", content, ...(state ? { state } : {}) });

describe("Честное зеркало", () => {
  it("находит обобщения, обесценивание и пассивную агрессию с цитатами и индексами", () => {
    const messages = [
      a("Привет"),
      u("Ты всегда опаздываешь, это невозможно."),
      a("Я опоздал один раз."),
      u("Ну конечно, один раз. Не драматизируй."),
    ];
    const habits = mirrorHabits(messages);
    const ids = habits.map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining(["generalizing", "devaluing", "passive-aggression"]));
    const g = habits.find((h) => h.id === "generalizing")!;
    expect(g.examples[0]).toEqual({ index: 1, quote: "Ты всегда опаздываешь, это невозможно." });
    expect(g.method).toMatch(/всегда/);
  });
  it("оправдания отмечаются только как повторяющаяся привычка, не по одной фразе", () => {
    const one = mirrorHabits([u("Ну просто я хотел сказать, извини.")]);
    expect(one.some((h) => h.id === "justifying")).toBe(false);
    const two = mirrorHabits([u("Ну просто я хотел сказать, извини."), a("Да?"), u("Прости, ну просто мне неудобно.")]);
    expect(two.some((h) => h.id === "justifying")).toBe(true);
  });
  it("не анализирует реплики собеседника", () => {
    expect(mirrorHabits([a("Ты всегда так! Не драматизируй."), u("Мне важно договориться о субботе.")])).toEqual([]);
  });
  it("ясная спокойная просьба не даёт ложных наблюдений", () => {
    expect(
      mirrorHabits([
        u("Мне важно, чтобы суббота осталась нашей."),
        a("Понимаю."),
        u("Давай договоримся: о переносах предупреждаем за два дня."),
      ]),
    ).toEqual([]);
  });
  it("неясная просьба без действия и срока отмечается, конкретная — нет", () => {
    expect(mirrorHabits([u("Может быть, как-нибудь поможешь?"), a("…"), u("Не знаю, если не сложно.")]).some((h) => h.id === "unclear-request")).toBe(true);
    expect(mirrorHabits([u("Может быть, поможешь завтра до обеда?"), a("…"), u("Не знаю, мне нужно, чтобы ты пришёл к шести.")]).some((h) => h.id === "unclear-request")).toBe(false);
  });
  it("поворотные моменты — реплики с заметным изменением состояния", () => {
    const s0 = initialState();
    const angry = { ...s0, trust: s0.trust - 15, irritation: s0.irritation + 20 };
    const calm = { ...angry, trust: angry.trust + 2 };
    const points = turningPoints([a("Привет", s0), u("Ты опять всё испортил!", angry), a("Что?!", angry), u("Ладно.", calm), a("Хм.", calm)]);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ index: 1, trust: -15, irritation: 20, reply: "Что?!" });
  });
});
