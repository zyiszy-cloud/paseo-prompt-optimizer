import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import {
  OptimizationPresetSchema,
  ResolvedEngineSchema,
  TargetModelFamilySchema,
} from "./settings";

export const ComposerContextHintSchema = z.object({
  composerContext: z.enum(["agent", "draft", "new-workspace"]).optional(),
  agentProvider: z.string().nullable().optional(),
  agentModel: z.string().nullable().optional(),
  agentMode: z.string().nullable().optional(),
  workspaceDirectory: z.string().nullable().optional(),
  workspaceName: z.string().nullable().optional(),
  workspaceBranch: z.string().nullable().optional(),
});

export type ComposerContextHint = z.infer<typeof ComposerContextHintSchema>;

export const MissingDetailSchema = z.object({
  question: z.string(),
  placeholder: z.string(),
});

export type MissingDetail = z.infer<typeof MissingDetailSchema>;

export const optimizePromptRpc = defineRpc({
  name: "prompt.optimize",
  input: z.object({
    prompt: z.string().min(1, "提示词不能为空").max(64000, "提示词过长（上限 64000 字符）"),
    preset: OptimizationPresetSchema.optional(),
    targetModelFamily: TargetModelFamilySchema.optional(),
    context: ComposerContextHintSchema.optional(),
  }),
  output: z.object({
    optimizedPrompt: z.string(),
    highlights: z.array(z.string()),
    missingDetails: z.array(MissingDetailSchema),
    detectedIntent: z.string(),
    presetUsed: OptimizationPresetSchema,
    targetModelUsed: TargetModelFamilySchema,
    workspaceUsed: z.string().nullable(),
    shieldedBlocksCount: z.number(),
    engineUsed: ResolvedEngineSchema,
    modelUsed: z.string(),
    durationMs: z.number(),
  }),
});

export const testEngineRpc = defineRpc({
  name: "prompt.test_engine",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    engine: ResolvedEngineSchema.or(z.literal("auto")),
    model: z.string(),
    durationMs: z.number(),
    message: z.string(),
  }),
});
