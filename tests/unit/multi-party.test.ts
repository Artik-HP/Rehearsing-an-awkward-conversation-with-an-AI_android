import { describe, expect, it } from "vitest";
import { nextSpeaker, packParticipant, unpackParticipants } from "../../shared/multi-party";

const mom = { name: "Мама", role: "мать", goal: "Чтобы вы приехали на все праздники" };
const dad = { name: "Папа", role: "отец", goal: "Чтобы в семье не было ссор" };
const sis = { name: "Оля", role: "сестра", goal: "Чтобы её не втягивали в спор" };

describe("5.0 §5: несколько участников", () => {
  it("отвечает тот, к кому обратились по имени", () => {
    expect(nextSpeaker([mom, dad], "Папа, а ты что думаешь?", "Мама").name).toBe("Папа");
    expect(nextSpeaker([mom, dad, sis], "Оля, скажи честно.", "Мама").name).toBe("Оля");
  });
  it("обращение по роли тоже учитывается", () => {
    expect(nextSpeaker([mom, dad], "А сестра тут при чём?", undefined)).toEqual(mom); // нет сестры — по кругу
    expect(nextSpeaker([mom, dad, sis], "Пусть сестра скажет.", "Мама").name).toBe("Оля");
  });
  it("без обращения — по кругу и не тот, кто говорил последним", () => {
    expect(nextSpeaker([mom, dad, sis], "Мне важно сказать своё.", "Мама").name).toBe("Папа");
    expect(nextSpeaker([mom, dad, sis], "Мне важно сказать своё.", "Оля").name).toBe("Мама");
  });
  it("упаковка в поля setup и обратно", () => {
    const setup = { mode: "multi", p1: packParticipant(mom), p2: packParticipant({ ...dad, name: "Папа|Иван" }) };
    const got = unpackParticipants(setup);
    expect(got).toHaveLength(2);
    expect(got[0]).toEqual(mom);
    expect(got[1].name).toBe("Папа/Иван");
    for (const v of Object.values(setup)) expect(v.length).toBeLessThanOrEqual(600);
  });
});
