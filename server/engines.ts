import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execCommand, spawnProcess, terminateProcess } from "@getpaseo/plugin/server";
import type { OptimizerSettings, ResolvedEngine } from "../shared/settings";

export interface EngineCallInput {
  systemPrompt: string;
  userMessage: string;
  combinedPrompt: string;
  jsonSchema?: Record<string, unknown>;
  settings: OptimizerSettings;
}

export interface EngineCallOutput {
  rawText: string;
  structuredOutput?: Record<string, unknown>;
  engineUsed: ResolvedEngine;
  modelUsed: string;
}

const SCRATCH_CWD = join(tmpdir(), "paseo-prompt-optimizer-cwd");

async function ensureScratchCwd(): Promise<string> {
  await mkdir(SCRATCH_CWD, { recursive: true });
  return SCRATCH_CWD;
}

function resolveApiKey(settings: OptimizerSettings, fallbackEnv: string): string {
  const envName = settings.apiKeyEnv.trim() || fallbackEnv;
  const value = process.env[envName];
  if (!value) {
    throw new Error(`未在守护进程环境变量中找到 ${envName}，请检查设置或切换其他引擎。`);
  }
  return value;
}

function normalizeErrorDetail(error: unknown): string {
  if (error instanceof Error) {
    const stderr = (error as Error & { stderr?: string }).stderr;
    if (typeof stderr === "string" && stderr.trim()) {
      const firstLines = stderr
        .trim()
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .slice(0, 4)
        .join(" | ");
      return `${error.message}: ${firstLines}`;
    }
    return error.message;
  }
  return String(error);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function execWithStdin(
  command: string,
  args: string[],
  stdinText: string,
  options: { cwd: string; timeoutMs: number },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(command, args, {
      cwd: options.cwd,
      stdio: "pipe",
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void terminateProcess(child);
      reject(new Error(`命令超时（>${Math.round(options.timeoutMs / 1000)}s）`));
    }, options.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const err = new Error(`进程退出码 ${code ?? "unknown"}`) as Error & { stderr?: string };
        err.stderr = stderr;
        reject(err);
      }
    });

    child.stdin.write(stdinText, "utf8");
    child.stdin.end();
  });
}

async function isCommandAvailable(command: string): Promise<boolean> {
  const probeCmd = process.platform === "win32" ? "where" : "which";
  try {
    await execCommand(probeCmd, [command], { timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

export async function resolveAutoEngine(settings: OptimizerSettings): Promise<ResolvedEngine> {
  if (settings.engine !== "auto") {
    return settings.engine;
  }

  const configuredKeyEnv = settings.apiKeyEnv.trim();
  if (configuredKeyEnv && process.env[configuredKeyEnv]) {
    if (configuredKeyEnv.toUpperCase().includes("ANTHROPIC")) {
      return "anthropic";
    }
    return "openai";
  }
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";

  if (await isCommandAvailable("agy")) return "agy";
  if (await isCommandAvailable("claude")) return "claude";
  if (await isCommandAvailable("codex")) return "codex";

  throw new Error(
    "未检测到可用的优化引擎。请在「设置 → 插件 → 提示词优化」中配置 OpenAI / Anthropic API，或在本机安装并登录 agy / claude / codex CLI。",
  );
}

async function runAgyEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const model = input.settings.model.trim() || "gemini-4-hydrogen-low";
  const cwd = await ensureScratchCwd();
  const useSchema = Boolean(input.jsonSchema);
  const args = ["--model", model, "--disable-slash-commands"];

  if (useSchema && input.jsonSchema) {
    args.push(
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(input.jsonSchema),
    );
  } else {
    args.push("--output-format", "text");
  }
  args.push(`-p=${input.combinedPrompt}`);

  const { stdout } = await execCommand("agy", args, {
    cwd,
    timeout: input.settings.timeoutSeconds * 1000,
    maxBuffer: 4 * 1024 * 1024,
  });

  const trimmed = stdout.trim();
  if (useSchema) {
    try {
      const envelope = JSON.parse(trimmed) as {
        conversation_id?: string;
        status?: string;
        structured_output?: unknown;
        response?: unknown;
      };
      if (envelope && typeof envelope === "object") {
        if (
          input.settings.autoCleanCliSessions &&
          typeof envelope.conversation_id === "string" &&
          /^[a-zA-Z0-9_-]{8,}$/.test(envelope.conversation_id)
        ) {
          void execCommand("agy", ["conversations", "clean", "-y", envelope.conversation_id], {
            cwd,
            timeout: 5000,
          }).catch(() => {});
        }

        const structured =
          envelope.structured_output &&
          typeof envelope.structured_output === "object" &&
          !Array.isArray(envelope.structured_output)
            ? (envelope.structured_output as Record<string, unknown>)
            : undefined;
        const responseText =
          typeof envelope.response === "string" ? envelope.response.trim() : trimmed;
        return {
          rawText: responseText,
          structuredOutput: structured,
          engineUsed: "agy",
          modelUsed: model,
        };
      }
    } catch {
      // Fall through to raw text parsing if envelope is non-JSON.
    }
  }

  return {
    rawText: trimmed,
    engineUsed: "agy",
    modelUsed: model,
  };
}

async function runClaudeEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const model = input.settings.model.trim() || "haiku";
  const cwd = await ensureScratchCwd();
  const args = [
    "-p",
    "--tools",
    "",
    "--no-session-persistence",
    "--output-format",
    "text",
    "--system-prompt",
    input.systemPrompt,
  ];
  if (model) {
    args.push("--model", model);
  }
  const { stdout } = await execWithStdin("claude", args, input.userMessage, {
    cwd,
    timeoutMs: input.settings.timeoutSeconds * 1000,
  });
  return {
    rawText: stdout.trim(),
    engineUsed: "claude",
    modelUsed: model || "default",
  };
}

async function runCodexEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const model = input.settings.model.trim();
  const cwd = await ensureScratchCwd();
  const args = [
    "exec",
    "--skip-git-repo-check",
    "--color",
    "never",
    "-c",
    'model_reasoning_effort="low"',
  ];
  if (model) {
    args.push("-m", model);
  }
  args.push("-");
  const { stdout } = await execWithStdin("codex", args, input.combinedPrompt, {
    cwd,
    timeoutMs: input.settings.timeoutSeconds * 1000,
  });
  return {
    rawText: stdout.trim(),
    engineUsed: "codex",
    modelUsed: model || "default",
  };
}

async function postOpenAiChat(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<Response> {
  return fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    },
    timeoutMs,
  );
}

async function runOpenAiEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const baseUrl = (input.settings.apiBaseUrl.trim() || "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  );
  const model = input.settings.model.trim() || "gpt-4o-mini";
  const apiKey = resolveApiKey(input.settings, "OPENAI_API_KEY");
  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const timeoutMs = input.settings.timeoutSeconds * 1000;

  const baseBody: Record<string, unknown> = {
    model,
    temperature: 0.2,
    messages: [
      { role: "system", content: input.systemPrompt },
      { role: "user", content: input.userMessage },
    ],
  };

  let response: Response;
  if (input.jsonSchema) {
    response = await postOpenAiChat(
      endpoint,
      apiKey,
      {
        ...baseBody,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "prompt_optimization",
            strict: true,
            schema: input.jsonSchema,
          },
        },
      },
      timeoutMs,
    );
    if (response.status === 400) {
      response = await postOpenAiChat(endpoint, apiKey, baseBody, timeoutMs);
    }
  } else {
    response = await postOpenAiChat(endpoint, apiKey, baseBody, timeoutMs);
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    throw new Error(`OpenAI API 返回 HTTP ${response.status}: ${bodyText.slice(0, 240)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim() ?? "";
  return {
    rawText: content,
    engineUsed: "openai",
    modelUsed: model,
  };
}

async function runAnthropicEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const baseUrl = (input.settings.apiBaseUrl.trim() || "https://api.anthropic.com/v1").replace(
    /\/+$/,
    "",
  );
  const model = input.settings.model.trim() || "claude-sonnet-4-5";
  const apiKey = resolveApiKey(input.settings, "ANTHROPIC_API_KEY");
  const endpoint = baseUrl.endsWith("/messages") ? baseUrl : `${baseUrl}/messages`;

  const response = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        temperature: 0.2,
        system: input.systemPrompt,
        messages: [{ role: "user", content: input.userMessage }],
      }),
    },
    input.settings.timeoutSeconds * 1000,
  );

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    throw new Error(`Anthropic API 返回 HTTP ${response.status}: ${bodyText.slice(0, 240)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const content = (data.content ?? [])
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n")
    .trim();

  return {
    rawText: content,
    engineUsed: "anthropic",
    modelUsed: model,
  };
}

export async function invokeOptimizerEngine(input: EngineCallInput): Promise<EngineCallOutput> {
  const resolved = await resolveAutoEngine(input.settings);
  try {
    switch (resolved) {
      case "agy":
        return await runAgyEngine(input);
      case "claude":
        return await runClaudeEngine(input);
      case "codex":
        return await runCodexEngine(input);
      case "openai":
        return await runOpenAiEngine(input);
      case "anthropic":
        return await runAnthropicEngine(input);
    }
  } catch (error) {
    throw new Error(`优化引擎 (${resolved}) 调用失败：${normalizeErrorDetail(error)}`);
  }
}
