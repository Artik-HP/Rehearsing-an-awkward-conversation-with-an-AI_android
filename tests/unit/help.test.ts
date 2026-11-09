import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guide, helpById, helpEntries } from "../../src/help/entries";
import { buildConversation, templates } from "../../src/pages/CreateConversation";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });

describe("5.1 §10: реестр подсказок", () => {
  it("каждая подсказка ⓘ в коде существует в реестре", () => {
    const used = new Set<string>();
    for (const f of files("src")) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/<HelpTip id="([^"]+)"/g)) used.add(m[1]);
      // Помощник label("Текст", "id") в конструкторе разговора.
      for (const m of text.matchAll(/label\("[^"]+", "([a-z-]+)"\)/g)) used.add(m[1]);
    }
    // Динамический id в конструкторе разговора.
    used.add("adaptive");
    used.add("difficulty");
    expect(used.size).toBeGreaterThan(8);
    for (const id of used) expect(helpById(id), id).toBeDefined();
  });
  it("ссылки на статьи справки существуют, тексты не пустые, id уникальны", () => {
    const ids = new Set(guide.map((g) => g.id));
    expect(new Set(helpEntries.map((e) => e.id)).size).toBe(helpEntries.length);
    for (const e of helpEntries) {
      expect(e.title.length, e.id).toBeGreaterThan(2);
      expect(e.description.length, e.id).toBeGreaterThan(10);
      if (e.relatedGuideId) expect(ids.has(e.relatedGuideId), e.id).toBe(true);
    }
    for (const g of guide) expect(g.simple.length, g.id).toBeLessThan(g.body.join(" ").length);
  });
  it("в руководстве есть все разделы 5.1 и десять ответов в FAQ", () => {
    expect(guide.map((g) => g.id)).toEqual(["start", "create", "dating", "intimacy", "voice", "openrouter", "faq"]);
    expect(guide.find((g) => g.id === "faq")!.body).toHaveLength(10);
  });
});

describe("5.1 §2: свой разговор", () => {
  const base = { ...templates[1].patch } as Record<string, string>;
  const form = {
    who: "Девушка, которая мне нравится",
    whoOther: "",
    situation: "Мы переписываемся неделю, хочу пригласить её на кофе.",
    goal: "Предложить встретиться",
    goalOther: "",
    character: "Застенчивый",
    level: "Обычная",
    name: "",
    age: "",
    backstory: "",
    speech: "",
    flirt: "нет" as const,
    forbidden: "",
    special: "",
    ...base,
  };
  it("пять полей достаточно, собеседница самостоятельна и может отказать", () => {
    const { scenario } = buildConversation(form);
    expect(scenario?.category).toBe("Романтические отношения");
    expect(scenario?.persona).toBe("shy");
    expect(scenario?.context).toMatch(/может .*отказать/);
    expect(scenario?.custom).toBe(true);
  });
  it("интимная цель требует совершеннолетия и правил согласия", () => {
    const minor = buildConversation({ ...form, goal: "Обсудить интимный вопрос", age: "16" });
    expect(minor.error).toMatch(/18\+/);
    const adult = buildConversation({ ...form, goal: "Обсудить интимный вопрос", age: "25" });
    expect(adult.scenario?.context).toMatch(/совершеннолетние.*согласие обязательно/i);
    expect(adult.scenario?.setup?.adultsOnly).toBe("да");
  });
  it("слишком короткое описание не запускается", () => {
    expect(buildConversation({ ...form, situation: "кофе" }).error).toBeDefined();
  });
  it("все десять шаблонов собираются в сценарии", () => {
    expect(templates).toHaveLength(10);
    for (const t of templates) expect(buildConversation({ ...form, ...t.patch } as typeof form).scenario, t.label).toBeDefined();
  });
});

import { readReply } from "../../shared/reply-reading";
describe("5.1 §15: почему она так ответила", () => {
  it("неопределённость даёт несколько толкований, включая вежливый отказ", () => {
    const r = readReply("Не знаю, может быть, как-нибудь потом.");
    expect(r.interpretations.join(" ")).toMatch(/не решил/);
    expect(r.interpretations.join(" ")).toMatch(/вежливый отказ/);
    expect(r.respectful.length).toBeGreaterThan(0);
  });
  it("прямой отказ не толкуется как «скрытое да»", () => {
    const r = readReply("Нет, я не хочу.");
    expect(r.signals).toContain("прямой отказ");
    expect(r.interpretations.join(" ")).not.toMatch(/интерес сохраняется/);
  });
  it("без признаков — честно говорит, что смысл неясен", () => {
    expect(readReply("Понятно.").interpretations[0]).toMatch(/Явных признаков нет/);
  });
});
