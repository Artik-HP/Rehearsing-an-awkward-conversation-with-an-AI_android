/**
 * 5.0 §5: разговор с несколькими виртуальными участниками.
 * Очерёдность определяет код, а не модель: отвечает тот, к кому обратились
 * по имени или роли, иначе — следующий по кругу, но не тот, кто говорил
 * последним. Модель получает список участников и одного говорящего на ход.
 * Каждый участник знает только своё и сказанное вслух — не чужие мысли.
 */
export interface Participant {
  name: string;
  role: string;
  goal: string;
}
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** Упаковка участника в строку поля setup (≤600 символов): «имя|роль|цель». */
export function packParticipant(p: Participant): string {
  const clean = (s: string, n: number) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim().slice(0, n);
  return `${clean(p.name, 40)}|${clean(p.role, 80)}|${clean(p.goal, 300)}`;
}
export function unpackParticipants(setup: Record<string, string> | undefined): Participant[] {
  if (!setup) return [];
  return ["p1", "p2", "p3"]
    .map((k) => setup[k])
    .filter((v): v is string => typeof v === "string" && v.includes("|"))
    .map((v) => {
      const [name, role, goal] = v.split("|");
      return { name: name.trim(), role: (role ?? "").trim(), goal: (goal ?? "").trim() };
    })
    .filter((p) => p.name.length > 0);
}

/** Кто отвечает на эту реплику пользователя. */
export function nextSpeaker(participants: readonly Participant[], userText: string, lastSpeaker?: string): Participant {
  if (!participants.length) throw new Error("Нет участников");
  const text = norm(userText);
  const stem = (w: string) => norm(w).slice(0, Math.max(3, Math.min(5, w.length - 1)));
  const addressed = participants.filter((p) => {
    const nameStem = stem(p.name).replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");
    const nameHit = new RegExp(`(^|[^а-яa-z])${nameStem}`, "i").test(text);
    const roleWord = norm(p.role).split(/\s+/).find((w) => w.length >= 4);
    const roleHit = roleWord ? text.includes(stem(roleWord)) : false;
    return nameHit || roleHit;
  });
  if (addressed.length === 1) return addressed[0];
  const pool = addressed.length > 1 ? addressed : participants;
  const lastIndex = participants.findIndex((p) => p.name === lastSpeaker);
  for (let i = 1; i <= participants.length; i++) {
    const candidate = participants[(lastIndex + i + participants.length) % participants.length];
    if (pool.includes(candidate) && candidate.name !== lastSpeaker) return candidate;
  }
  return pool[0];
}
