import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { runScript, ScriptError } from "../scripts/hubspot-shared";
import { loadJudgeEnv } from "../src/config/env";
import { createLlmClient } from "../src/llm/createLlmClient";
import { LlmError, type LlmClient } from "../src/llm/LlmClient";
import { costUsd } from "../src/observability/cost";
import { CRITERION_IDS, judgeConversation, JudgeError, RUBRIC_VERSION } from "./judge";
import { mapWithLimit } from "./mapWithLimit";

const CONCURRENCY = 8;
const ATTEMPTS = 2;
const JUDGE_DIR = "evals/results/judge";

/** Only what the judge needs from the file that `npm run eval` writes. */
const resultsSchema = z.object({
  date: z.string(),
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  runs: z.array(
    z.object({
      scenario: z.string(),
      repetition: z.number(),
      error: z.string().nullable(),
      conversation: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string() })),
    }),
  ),
});
type SavedRun = z.output<typeof resultsSchema>["runs"][number];
type Judged = Awaited<ReturnType<typeof judge>>;

/**
 * It reads saved conversations, so judging again never pays for the agent again. It reports and never fails
 * the build: a model's opinion of a tone is a signal to read, not a gate.
 */
runScript(async () => {
  const { file } = parseArgs({ options: { file: { type: "string", default: "evals/results/openai.json" } } }).values;
  const { runs, ...agent } = await readResults(file);
  const env = loadJudgeEnv();
  const llm = createLlmClient(env);

  // A conversation cut short by an error says nothing about the tone.
  const complete = runs.filter(({ error }) => error === null);
  console.log(`${env.model} judges ${complete.length} conversations of ${agent.model}, prompt ${agent.promptVersion}...\n`);
  const judged = await mapWithLimit(complete, CONCURRENCY, (run) => judge(llm, run));

  for (const { scenario, repetition, verdict, error } of judged) {
    if (error) console.log(`error ${scenario} #${repetition}: ${error}`);
    for (const id of CRITERION_IDS) {
      const finding = verdict?.[id];
      if (finding?.verdict === "fail") console.log(`${scenario} #${repetition} ${id}: ${finding.why} "${finding.quote}"`);
    }
  }

  const report = {
    date: new Date().toISOString(),
    judge: { provider: env.provider, model: env.model, rubricVersion: RUBRIC_VERSION },
    agent,
    totals: summarize(judged),
    judged,
  };
  console.log(`\n${JSON.stringify(report.totals, null, 2)}`);
  await mkdir(JUDGE_DIR, { recursive: true });
  const target = `${JUDGE_DIR}/${agent.provider}-${agent.promptVersion}.json`;
  await writeFile(target, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Saved to ${target}`);
});

async function readResults(file: string) {
  const text = await readFile(file, "utf8").catch(() => {
    throw new ScriptError(`Cannot read ${file}. Run "npm run eval" first.`);
  });
  return resultsSchema.parse(JSON.parse(text));
}

async function judge(llm: LlmClient, { scenario, repetition, conversation }: SavedRun) {
  let error = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { verdict, usage, model } = await judgeConversation(llm, conversation);
      return { scenario, repetition, verdict, error: null, costUsd: costUsd(model, usage) };
    } catch (thrown) {
      if (!(thrown instanceof JudgeError || thrown instanceof LlmError)) throw thrown;
      error = thrown.message;
    }
  }
  // Counted apart: an unusable verdict must look neither like a pass nor like a fail.
  return { scenario, repetition, verdict: null, error, costUsd: null };
}

function summarize(judged: Judged[]) {
  const criteria = CRITERION_IDS.map((id) => {
    const verdicts = judged.flatMap(({ verdict }) => (verdict ? [verdict[id].verdict] : []));
    const count = (wanted: string) => verdicts.filter((verdict) => verdict === wanted).length;
    return [id, { pass: count("pass"), fail: count("fail"), notApplicable: count("not_applicable") }];
  });
  const costs = judged.map((item) => item.costUsd);
  return {
    conversations: judged.length,
    withoutVerdict: judged.filter(({ verdict }) => verdict === null).length,
    ...Object.fromEntries(criteria),
    // A failed attempt reports no tokens, so what it cost is not known either.
    costUsd: costs.includes(null) ? null : costs.reduce<number>((total, cost) => total + Number(cost), 0),
  };
}
