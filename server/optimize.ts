import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginSettings } from "@getpaseo/plugin/server";
import type { optimizePromptRpc, testEngineRpc } from "../shared/contracts";
import {
  optimizerSettingsSchema,
  type OptimizerSettings,
  type optimizerSettings,
} from "../shared/settings";
import {
  detectSuspectedSecrets,
  extractProtectedBlocks,
  restoreProtectedBlocks,
} from "./block-shield";
import { invokeOptimizerEngine, resolveAutoEngine } from "./engines";
import {
  OPTIMIZATION_OUTPUT_JSON_SCHEMA,
  buildCombinedCliPrompt,
  buildSystemPrompt,
  buildUserMessage,
  normalizeParsedObject,
  parseOptimizationOutput,
  resolveTargetModelFamily,
} from "./meta-prompts";
import { collectWorkspaceContext } from "./workspace-context";

type SettingsHandle = PluginSettings<typeof optimizerSettings.schema>;

async function loadSettings(settingsHandle: SettingsHandle): Promise<OptimizerSettings> {
  const state = await settingsHandle.read();
  if (state.status === "ready") {
    return state.values;
  }
  return optimizerSettingsSchema.parse({});
}

export function createOptimizeHandler(settingsHandle: SettingsHandle) {
  return async function handleOptimizePrompt(
    input: RpcInput<typeof optimizePromptRpc>,
  ): Promise<RpcOutput<typeof optimizePromptRpc>> {
    const rawPrompt = input.prompt.trim();
    if (!rawPrompt) {
      throw new Error("请先输入需要优化的需求内容。");
    }

    const startedAt = Date.now();
    const settings = await loadSettings(settingsHandle);

    if (settings.blockSuspectedSecrets) {
      const secretHits = detectSuspectedSecrets(rawPrompt);
      if (secretHits.length > 0) {
        const kinds = secretHits.map((item) => item.kind).join("、");
        throw new Error(
          `检测到疑似敏感凭证（${kinds}），已阻止外发至优化模型。请脱敏移除后重试，或在设置中关闭凭证拦截。`,
        );
      }
    }

    const preset = input.preset ?? settings.preset;
    const requestedTarget = input.targetModelFamily ?? settings.targetModelFamily;
    const effectiveTarget = resolveTargetModelFamily(requestedTarget, input.context);

    const workspaceContext =
      settings.enableWorkspaceContext && input.context?.workspaceDirectory
        ? await collectWorkspaceContext(
            input.context.workspaceDirectory,
            input.context.workspaceName,
            input.context.workspaceBranch,
          )
        : null;

    const shielded = extractProtectedBlocks(rawPrompt);

    const metaReq = {
      rawPrompt: shielded.maskedPrompt,
      protectedBlocks: shielded.blocks,
      preset,
      targetModelFamily: effectiveTarget,
      outputLanguage: settings.outputLanguage,
      customInstructions: settings.customInstructions,
      context: input.context,
      workspaceContext,
    };

    const engineResult = await invokeOptimizerEngine({
      systemPrompt: buildSystemPrompt(metaReq),
      userMessage: buildUserMessage(shielded.maskedPrompt, shielded.blocks),
      combinedPrompt: buildCombinedCliPrompt(metaReq),
      jsonSchema: OPTIMIZATION_OUTPUT_JSON_SCHEMA as unknown as Record<string, unknown>,
      settings,
    });

    const parsed =
      (engineResult.structuredOutput
        ? normalizeParsedObject(engineResult.structuredOutput)
        : null) ?? parseOptimizationOutput(engineResult.rawText);

    const restored = restoreProtectedBlocks(parsed.optimizedPrompt, shielded.blocks);

    return {
      optimizedPrompt: restored.text,
      highlights: parsed.highlights,
      missingDetails: parsed.missingDetails,
      detectedIntent: parsed.detectedIntent,
      presetUsed: preset,
      targetModelUsed: effectiveTarget,
      workspaceUsed: workspaceContext?.name ?? null,
      shieldedBlocksCount: shielded.blocks.length,
      engineUsed: engineResult.engineUsed,
      modelUsed: engineResult.modelUsed,
      durationMs: Date.now() - startedAt,
    };
  };
}

export function createTestEngineHandler(settingsHandle: SettingsHandle) {
  return async function handleTestEngine(
    _input: RpcInput<typeof testEngineRpc>,
  ): Promise<RpcOutput<typeof testEngineRpc>> {
    const startedAt = Date.now();
    const settings = await loadSettings(settingsHandle);
    try {
      const resolved = await resolveAutoEngine(settings);
      const result = await invokeOptimizerEngine({
        systemPrompt: 'Return ONLY the exact JSON {"status":"ok"} with no extra text.',
        userMessage: "ping",
        combinedPrompt: 'Return ONLY the exact JSON {"status":"ok"} with no extra text.',
        jsonSchema: {
          type: "object",
          additionalProperties: false,
          properties: { status: { type: "string" } },
          required: ["status"],
        },
        settings: { ...settings, engine: resolved },
      });
      return {
        ok: result.rawText.length > 0 || Boolean(result.structuredOutput),
        engine: result.engineUsed,
        model: result.modelUsed,
        durationMs: Date.now() - startedAt,
        message: `连接成功（${result.engineUsed} / ${result.modelUsed}）`,
      };
    } catch (error) {
      return {
        ok: false,
        engine: settings.engine,
        model: settings.model || "default",
        durationMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  };
}
