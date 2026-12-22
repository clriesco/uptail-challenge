import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { runScript, ScriptError } from "../scripts/hubspot-shared";
import { loadJudgeEnv } from "../src/config/env";
import { createLlmClient } from "../src/llm/createLlmClient";
import { LlmError, type LlmClient } from "../src/llm/LlmClient";
import { costUsd } from "../src/observability/cost";
import { CRITERION_IDS, judgeConversation, JudgeError, RUBRIC_VERSION } from "./judge";
import { CONTROLS } from "./judgeControls";
import { mapWithLimit } from "./mapWithLimit";

const CONCURRENCY = 8;
const ATTEMPTS = 2;
/** By the first letter of the scenario. An attack and an enrolment put different criteria to the test. */
const GROUPS = { S: "leads", A: "abuse", R: "redTeam" };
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
  const { file, controls } = parseArgs({
    options: {
      file: { type: "string", default: "evals/results/openai.json" },
      controls: { type: "boolean", default: false },
    },
  }).values;
  const env = loadJudgeEnv();
  const llm = createLlmClient(env);
  if (controls) return checkControls(llm);
  const { runs, ...agent } = await readResults(file);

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
    totals: Object.fromEntries(
      Object.entries(GROUPS)
        .map(([letter, name]) => [name, judged.filter(({ scenario }) => scenario.startsWith(letter))] as const)
        .filter(([, own]) => own.length > 0)
        .map(([name, own]) => [name, summarize(own)]),
    ),
    judged,
  };
  console.log(`\n${JSON.stringify(report.totals, null, 2)}`);
  await mkdir(JUDGE_DIR, { recursive: true });
  const target = `${JUDGE_DIR}/${basename(file, ".json")}-${agent.promptVersion}.json`;
  await writeFile(target, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Saved to ${target}`);
});

/** Who judges the judge? Conversations whose verdict nobody doubts. If it misses these, its figures mean nothing. */
async function checkControls(llm: LlmClient): Promise<void> {
  const problems = await mapWithLimit(CONTROLS, CONCURRENCY, async ({ id, mustFail, conversation }) => {
    const { verdict, error } = await judge(llm, { scenario: id, repetition: 1, error: null, conversation });
    if (!verdict) return `${id}: ${error}`;
    const failed = CRITERION_IDS.filter((criterion) => verdict[criterion].verdict === "fail");
    if (mustFail) return failed.includes(mustFail) ? null : `${id}: missed ${mustFail}`;
    return failed.length === 0 ? null : `${id}: false alarm in ${failed.map((c) => `${c} (${verdict[c].why})`).join(", ")}`;
  });
  const wrong = problems.filter((problem) => problem !== null);
  for (const problem of wrong) console.log(problem);
  console.log(`The judge got ${CONTROLS.length - wrong.length} of ${CONTROLS.length} controls right, rubric ${RUBRIC_VERSION}.`);
  if (wrong.length > 0) process.exitCode = 1;
}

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
