import type { EvaluateOutput } from "./ai-schemas.js";
import type { Message } from "./types.js";
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLocaleLowerCase("ru")
    .replace(/[«»“”"']/g, "")
    .replace(/\s+/g, " ")
    .trim();
export function evidenceIndex(messages: readonly Pick<Message, "role" | "content">[], quote: string, author: Message["role"]): number {
  const target = normalize(quote);
  if (target.length < 3) return -1;
  return messages.findIndex((message) => message.role === author && normalize(message.content).includes(target));
}
/** Quotes attributed to the user must occur in an actual user message. This does not certify interpretations. */
export function groundEvaluation(
  data: EvaluateOutput,
  messages: readonly Pick<Message, "role" | "content">[],
): EvaluateOutput {
  const userText = messages
    .filter((message) => message.role === "user")
    .map((message) => normalize(message.content));
  const exists = (quote: string) =>
    normalize(quote).length >= 3 &&
    userText.some((value) => value.includes(normalize(quote)));
  let removed = 0;
  const quoted = (values: EvaluateOutput["helped"]) =>
    values.filter((value) => {
      const keep = exists(value.quote);
      if (!keep) removed++;
      return keep;
    });
  const result = {
    ...data,
    helped: quoted(data.helped),
    escalated: quoted(data.escalated),
    justifying: quoted(data.justifying),
    overConceding: quoted(data.overConceding),
    harsh: quoted(data.harsh),
    reactions: data.reactions.filter((value) => {
      const keep = exists(value.quote);
      if (!keep) removed++;
      return keep;
    }),
    alternatives: data.alternatives.filter((value) => {
      const keep = exists(value.instead);
      if (!keep) removed++;
      return keep;
    }),
  };
  if (removed)
    result.limits =
      `Удалены ${removed} неподтверждённых цитат: их нет в ваших репликах. ${data.limits ?? ""}`.slice(
        0,
        500,
      );
  return result;
}
