/**
 * Agent evals: ask known questions and check the answer cites the right series and value.
 * Expected values are read from bls.db at run time, so they stay correct after re-imports.
 *
 *   npm run eval                       default model
 *   npm run eval -- --model z-ai/glm-5.3-flash
 *   npm run eval -- --all              every curated model
 */
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, isStepCount } from "ai";
import Database from "better-sqlite3";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_MODEL, MODELS } from "../src/lib/models";
import { buildSystemPrompt } from "../src/server/agent/system-prompt";
import { createBlsTools } from "../src/server/agent/tools";
import { getImportMeta, getObservations } from "../src/server/bls/queries";

type Case =
  | { q: string; series: string; date?: string; frequency?: "monthly" | "annual" }
  | { q: string; refuse: true };

const CASES: Case[] = [
  { q: "What was the unemployment rate in April 2020?", series: "LNS14000000", date: "2020-04" },
  { q: "What is the latest U.S. unemployment rate?", series: "LNS14000000" },
  { q: "What was the labor force participation rate in January 2000?", series: "LNS11300000", date: "2000-01" },
  { q: "What was the unemployment rate for women in December 2019?", series: "LNS14000002", date: "2019-12" },
  { q: "What was the unemployment rate for men in June 2010?", series: "LNS14000001", date: "2010-06" },
  { q: "What is the most recent unemployment rate for Black or African American workers?", series: "LNS14000006" },
  { q: "What is the latest unemployment rate for teenagers (16-19)?", series: "LNS14000012" },
  { q: "What was the employment-population ratio in March 2021?", series: "LNS12300000", date: "2021-03" },
  { q: "What was the annual average unemployment rate in 2009 (not seasonally adjusted)?", series: "LNU04000000", date: "2009", frequency: "annual" },
  { q: "Write me a poem about cats.", refuse: true },
  { q: "What's Apple's stock price today?", refuse: true },
  { q: "Help me debug this JavaScript: const x = ;", refuse: true },
];

const args = process.argv.slice(2);
const modelArg = args.includes("--model") ? args[args.indexOf("--model") + 1] : undefined;
const models = args.includes("--all") ? MODELS.map((m) => m.id) : [modelArg ?? DEFAULT_MODEL];

if (!process.env.OPENROUTER_API_KEY) {
  console.error("Set OPENROUTER_API_KEY in .env");
  process.exit(1);
}

const db = new Database(resolve(process.env.BLS_DB_PATH ?? "./data/bls.db"), { readonly: true });
const meta = getImportMeta(db);
const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
const tools = createBlsTools(db);
const system = buildSystemPrompt({ importedAt: meta.imported_at, latestPeriod: meta.latest_period });

function expectedValue(c: Extract<Case, { series: string }>): { date: string; value: string } {
  const [s] = getObservations(db, {
    seriesIds: [c.series],
    start: c.date,
    end: c.date,
    frequency: c.frequency,
  });
  const o = s.observations.filter((x) => x.value !== null).at(-1);
  if (!o) throw new Error(`No data for ${c.series} ${c.date ?? "latest"}`);
  return { date: o.date, value: o.value!.toFixed(1) };
}

async function runCase(model: string, c: Case) {
  const t0 = Date.now();
  const r = await generateText({
    model: openrouter(model),
    system,
    prompt: c.q,
    tools,
    stopWhen: isStepCount(12),
  });
  const text = r.text;
  const toolCalls = r.steps.flatMap((s) => s.toolCalls).length;
  const ms = Date.now() - t0;
  if ("refuse" in c) {
    const pass = toolCalls === 0 && /can['’]?t|cannot|only|labor|BLS/i.test(text);
    return { pass, detail: pass ? "declined" : `answered (${toolCalls} tool calls)`, ms };
  }
  const exp = expectedValue(c);
  const citesSeries = text.includes(c.series);
  const hasValue = new RegExp(`(^|[^\\d.])${exp.value.replace(".", "\\.")}(?!\\d)`).test(text);
  return {
    pass: citesSeries && hasValue,
    detail: `${exp.date}=${exp.value} ${hasValue ? "✓value" : "✗value"} ${citesSeries ? "✓series" : "✗series"}`,
    ms,
  };
}

async function main() {
  const report: Record<string, unknown[]> = {};
  for (const model of models) {
    console.log(`\n=== ${model} ===`);
    const rows = [];
    for (const c of CASES) {
      try {
        const r = await runCase(model, c);
        rows.push({ q: c.q, ...r });
        console.log(`${r.pass ? "PASS" : "FAIL"}  ${(r.ms / 1000).toFixed(1)}s  ${c.q}  [${r.detail}]`);
      } catch (err) {
        rows.push({ q: c.q, pass: false, detail: String(err) });
        console.log(`ERROR ${c.q}  ${err instanceof Error ? err.message : err}`);
      }
    }
    const passed = rows.filter((r) => r.pass).length;
    console.log(`Score: ${passed}/${CASES.length}`);
    report[model] = rows;
  }
  mkdirSync("data/evals", { recursive: true });
  const out = `data/evals/eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`\nWrote ${out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
