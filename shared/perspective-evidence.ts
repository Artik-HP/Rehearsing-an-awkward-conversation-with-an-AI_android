import type { PerspectiveOutput } from "./ai-schemas.js";
import type { Message } from "./types.js";
const normalized = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("ru").replace(/\s+/g, " ").trim();
/** A hypothesis may use either speaker, but its evidence must belong to that speaker. */
export function groundPerspective(
  data: PerspectiveOutput,
  messages: readonly Pick<Message, "role" | "content">[],
): PerspectiveOutput {
  const hypotheses = data.hypotheses.filter(
    (item) =>
      normalized(item.quote).length >= 3 &&
      messages.some(
        (message) =>
          message.role === item.speaker &&
          normalized(message.content).includes(normalized(item.quote)),
      ),
  );
  const removed = data.hypotheses.length - hypotheses.length;
  return {
    ...data,
    hypotheses,
    limits: removed
      ? `Удалены ${removed} неподтверждённых цитат. ${data.limits}`.slice(
          0,
          700,
        )
      : data.limits,
  };
}
