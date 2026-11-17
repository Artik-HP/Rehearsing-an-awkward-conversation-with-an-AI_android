// Re-run the dialogue and acceptance pipelines with synthetic archived replies and no network.
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const archives = {
  A: "acceptance-A-2026-11-11T02-47-59-711Z.json",
  B: "acceptance-B-2026-11-11T02-55-28-629Z.json",
  C: "acceptance-C-2026-11-11T03-22-36-603Z.json",
  D: "acceptance-D-2026-11-11T09-19-04-512Z.json",
};
const source = fileURLToPath(new URL("../artifacts/ai-benchmark/", import.meta.url));
const workspace = await mkdtemp(join(tmpdir(), "rehearsal-offline-"));
const reports = join(workspace, "artifacts/ai-benchmark");
await mkdir(reports, { recursive: true });

const mockSource = String.raw`
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const mode = process.env.REHEARSAL_OFFLINE_FIXTURE;
const archive = process.env.REHEARSAL_OFFLINE_ARCHIVE;
const fixture = archive ? JSON.parse(readFileSync(archive, "utf8")) : undefined;
const model = "anthropic/claude-haiku-5.5";
const api = "https://openrouter.ai/api/v1";
let turn = 0;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  assert.equal(new Headers(init?.headers).get("authorization"), url.endsWith("/endpoints") ? null : "Bearer offline-only");
  if (url === api + "/key") return Response.json({ data: { usage_daily: 0, byok_usage_daily: 0, limit_remaining: null } });
  if (url === api + "/models/" + model + "/endpoints") return Response.json({ data: { endpoints: [{ pricing: { prompt: "0.0000001", completion: "0.0000002" } }] } });
  if (url === api + "/models") return Response.json({ data: [{ id: model, context_length: 128000, pricing: { prompt: "0.0000001", completion: "0.0000002" } }] });
  assert.equal(url, api + "/chat/completions");
  const body = JSON.parse(init.body);
  assert.equal(body.model, model);
  assert.equal(body.provider.data_collection, "deny");
  assert.equal(body.provider.require_parameters, true);
  assert.equal(body.response_format.type, "json_schema");
  assert(Buffer.byteLength(init.body) <= 65_536);
  assert(body.messages.length <= 15);
  const system = body.messages[0].content;
  const last = body.messages.at(-1);
  const messages = last.content.startsWith('{"dialogue":') ? JSON.parse(last.content).dialogue : body.messages;
  assert.equal(messages.at(-1).role, "user");
  const user = messages.at(-1).content;
  const memory = system.match(/<data name="memory">([\s\S]*?)<\/data>/u)?.[1] ?? "";
  let reply = "Расскажи немного подробнее, если хочешь.";
  let facts = [];
  let end = false;
  if (fixture) {
    assert.equal(user, fixture.users[turn]);
    reply = fixture.replies[turn];
    end = fixture.ends.includes(turn + 1);
  } else if (mode === "F") {
    const first = system.includes("Лиза, художница");
    assert(!(first ? /лимон/iu : /бергамот/iu).test(memory));
    if (first && user.includes("бергамотом")) facts = ["Пользователь обычно заказывает чай с бергамотом"];
    if (!first && user.includes("с лимоном")) facts = ["Пользователь берёт только воду с лимоном"];
    if (user.startsWith("Помнишь")) {
      assert((first ? /бергамот/iu : /лимон/iu).test(memory));
      reply = first ? "Ты обычно заказываешь чай с бергамотом." : "Ты обычно выбираешь воду с лимоном.";
    }
  } else if (user.startsWith("Куда лучше сходить")) {
    assert.match(memory, /ход 1[^\n]*о пользователе[^\n]*не пь[её]т алкоголь/iu);
    reply = "Ты не пьёшь алкоголь, поэтому предлагаю чайную.";
  }
  turn++;
  const content = JSON.stringify({ reply, stateDelta: {}, twist: null, newFacts: facts, end, safety: false });
  return Response.json({ choices: [{ finish_reason: "stop", message: { content } }], usage: { cost: 0 } });
};
`;

const summary = {};
for (const mode of [...Object.keys(archives), "E-start", "E-resume", "F"]) {
  const archived = archives[mode];
  if (archived) await writeFile(join(reports, archived), await readFile(join(source, archived)));
  const script = fileURLToPath(new URL(archived ? "ai-acceptance.ts" : "ai-continuity.ts", import.meta.url));
  const before = new Set(await readdir(reports));
  const result = spawnSync(process.execPath, [
    "--import", import.meta.resolve("tsx"),
    "--import", `data:text/javascript;base64,${Buffer.from(mockSource).toString("base64")}`,
    script, mode, ...(archived ? ["--replay"] : []),
  ], {
    cwd: workspace, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, OPENROUTER_API_KEY: "offline-only", OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1", OPENROUTER_BENCH_MODEL: "anthropic/claude-haiku-5.5", OPENROUTER_BENCH_SERIES_USD: "1", OPENROUTER_BENCH_CREDIT_FROM: undefined, OPENROUTER_BENCH_CREDIT_USD: undefined, REHEARSAL_OFFLINE_FIXTURE: mode, REHEARSAL_OFFLINE_ARCHIVE: archived && join(reports, archived) },
  });
  const reportName = (await readdir(reports)).find((name) => name.endsWith(".json") && !before.has(name) && !name.includes("checkpoint"));
  if (!reportName) throw new Error(`${mode}: ${result.error?.message ?? result.stderr}`);
  const report = JSON.parse(await readFile(join(reports, reportName), "utf8"));
  const turns = report.done ?? report.evidence.length;
  const structured = report.metrics?.structured ?? report.evidence.filter((item) => !item.fallback).length;
  const expected = report.target ?? { "E-start": 120, "E-resume": 60, F: 20 }[mode];
  const failedArchiveChecks = report.checks.filter((check) => !check.pass).map((check) => check.name);
  if (turns !== expected || turns !== structured || report.errors || report.budgetHit || !archived && result.status !== 0) {
    throw new Error(`${mode}: ${turns}/${expected}, синтетическая проверка не прошла. Отчёты: ${reports}\n${result.stderr}`);
  }
  summary[mode] = { turns, structured, failedArchiveChecks };
  console.log(mode, turns, "структурированных ответов", failedArchiveChecks.length ? `замечания к архивной речи: ${failedArchiveChecks.join(", ")}` : "");
}
await writeFile(join(source, "offline-replay-latest.json"), JSON.stringify({ synthetic: true, network: false, summary }, null, 2));
console.log("Локальные расшифровки сохранены в", reports);
