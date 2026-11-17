import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it.each(["daily", "credit"])("сохраняет резерв между процессами и останавливает следующий запуск по лимиту %s", (limit) => {
  const workspace = mkdtempSync(join(tmpdir(), "rehearsal-haiku-budget-"));
  const reports = join(workspace, "artifacts/ai-benchmark");
  const ledgerPath = join(reports, "haiku-budget.jsonl");
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const moduleUrl = new URL("../../scripts/haiku-live-budget.ts", import.meta.url).href;
  const script = [
    "globalThis.fetch = async (url) => {",
    `  if (url.endsWith('/key')) return Response.json({data:{usage_daily:${limit === "credit" ? 0 : 1.99},byok_usage_daily:0,limit_remaining:null}});`,
    "  if (url.endsWith('/endpoints')) return Response.json({data:{endpoints:[{pricing:{prompt:'0.0000001',completion:'0.0000005'}}]}});",
    "  console.log('synthetic-completion');",
    "  return Response.json({choices:[{message:{content:'{}'}}],usage:{prompt_tokens_details:{cached_tokens:12,cache_write_tokens:3},completion_tokens_details:{reasoning_tokens:4}}});",
    "};",
    "const {openHaikuLiveBudget}=await import(" + JSON.stringify(moduleUrl) + ");",
    "const budget=await openHaikuLiveBudget('synthetic-key',0.009);",
    "await budget.fetch('https://openrouter.ai/api/v1/chat/completions',{body:JSON.stringify({model:'anthropic/claude-haiku-5.5',max_tokens:3000,messages:[{role:'user',content:'я'.repeat(4000)}]})});",
    "const blocked = await budget.fetch('https://openrouter.ai/api/v1/chat/completions',{body:JSON.stringify({model:'anthropic/claude-haiku-5.5',max_tokens:3000,messages:[{role:'user',content:'я'.repeat(31000)}]})});",
    "if (blocked.status !== 403) throw Error('expected series limit');",
    "console.log(JSON.stringify({report:budget.report,sample:budget.samples[0]}));",
  ].join("\n");
  const invoke = () => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "--eval", script], {
    cwd: workspace, encoding: "utf8", timeout: 10000,
    env: { ...process.env, OPENROUTER_BENCH_CREDIT_FROM: limit === "credit" ? yesterday : undefined, OPENROUTER_BENCH_CREDIT_USD: limit === "credit" ? "0.65" : undefined },
  });
  try {
    if (limit === "credit") {
      mkdirSync(reports, { recursive: true });
      writeFileSync(ledgerPath, `${JSON.stringify({ id: "yesterday", day: yesterday, baseline: 0, usd: 0.64 })}\n`);
    }
    const first = invoke();
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout.match(/synthetic-completion/g)).toHaveLength(1);
    const firstOutput = JSON.parse(first.stdout.trim().split("\n").at(-1)!);
    expect(firstOutput.report.stoppedBy).toBe("series");
    expect(firstOutput.sample).toMatchObject({ cachedPromptTokens: 12, cacheWriteTokens: 3, reasoningTokens: 4 });
    const ledger = readFileSync(ledgerPath, "utf8");
    expect(JSON.parse(ledger.trim().split("\n").at(-1)!).usd).toBeGreaterThan(0.001);
    const second = invoke();
    expect(second.status).toBe(1);
    expect(second.stderr).toContain("доступно");
    expect(second.stdout).not.toContain("synthetic-completion");
  } finally {
    for (const file of ["haiku-budget.jsonl", "haiku-budget.lock"]) {
      const path = join(reports, file);
      if (existsSync(path)) unlinkSync(path);
    }
    for (const dir of [reports, join(workspace, "artifacts"), workspace]) {
      if (existsSync(dir)) rmdirSync(dir);
    }
  }
}, 15000);
