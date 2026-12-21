import { z } from "zod";

type EnvSource = Record<string, string | undefined>;

/** Raised for missing or malformed configuration. The message never contains values. */
export class EnvError extends Error {
  override name = "EnvError";
}

const llmProviderSchema = z.object({
  LLM_PROVIDER: z.enum(["openai", "anthropic"], "must be openai or anthropic").default("openai"),
});

const openAiSchema = z.object({
  OPENAI_API_KEY: z.string(),
  OPENAI_MODEL: z.string().default("gpt-6-luna"),
});

const anthropicSchema = z.object({
  ANTHROPIC_API_KEY: z.string(),
  ANTHROPIC_MODEL: z.string().default("claude-haiku-5-5"),
});

const hubSpotSchema = z.object({
  HUBSPOT_ACCESS_TOKEN: z.string(),
  // An empty list means "everyone", so a typo such as "," must fail instead of silently opening access.
  ALLOWED_CONTACT_IDS: z
    .string()
    .regex(/^\d+(\s*,\s*\d+)*$/, "must be a comma-separated list of numeric contact ids")
    .transform((value) => value.split(",").map((id) => id.trim()))
    .optional(),
  DEMO_ACCESS_CODE: z.string().optional(),
});

export type LlmEnv = {
  provider: "openai" | "anthropic";
  apiKey: string;
  model: string;
};

export type HubSpotEnv = {
  accessToken: string;
  /** `null` means every contact is allowed. */
  allowedContactIds: string[] | null;
  /** `null` means the demo does not ask for a code. */
  demoAccessCode: string | null;
};

/** Requires only the key of the selected provider. */
export function loadLlmEnv(source: EnvSource = process.env): LlmEnv {
  const { LLM_PROVIDER: provider } = parseEnv(llmProviderSchema, source);

  if (provider === "anthropic") {
    const env = parseEnv(anthropicSchema, source);
    return { provider, apiKey: env.ANTHROPIC_API_KEY, model: env.ANTHROPIC_MODEL };
  }
  const env = parseEnv(openAiSchema, source);
  return { provider, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL };
}

export function loadHubSpotEnv(source: EnvSource = process.env): HubSpotEnv {
  const env = parseEnv(hubSpotSchema, source);
  return {
    accessToken: env.HUBSPOT_ACCESS_TOKEN,
    allowedContactIds: env.ALLOWED_CONTACT_IDS ?? null,
    demoAccessCode: env.DEMO_ACCESS_CODE ?? null,
  };
}

function parseEnv<Schema extends z.ZodObject>(schema: Schema, source: EnvSource): z.output<Schema> {
  // `KEY=` in a .env file arrives as "", which must behave like an absent variable.
  const present = Object.fromEntries(
    Object.keys(schema.shape).map((name) => [name, source[name]?.trim() || undefined]),
  );

  const result = schema.safeParse(present);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = String(issue.path[0]);
    return present[name] === undefined ? `${name} is missing` : `${name} ${issue.message}`;
  });
  throw new EnvError(`Invalid environment: ${problems.join("; ")}. See .env.example.`);
}
