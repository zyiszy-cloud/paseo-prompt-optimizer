import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const OptimizationPresetSchema = z.enum([
  "auto",
  "coding",
  "plan-first",
  "ambitious",
  "bugfix",
  "spec",
  "concise",
]);

export type OptimizationPreset = z.infer<typeof OptimizationPresetSchema>;

export const TargetModelFamilySchema = z.enum(["auto", "claude", "codex", "gemini"]);
export type TargetModelFamily = z.infer<typeof TargetModelFamilySchema>;

export const OutputLanguageSchema = z.enum(["auto", "zh-CN", "en"]);
export type OutputLanguage = z.infer<typeof OutputLanguageSchema>;

export const OptimizerEngineSchema = z.enum([
  "auto",
  "agy",
  "openai",
  "anthropic",
  "claude",
  "codex",
]);
export type OptimizerEngine = z.infer<typeof OptimizerEngineSchema>;

export const ResolvedEngineSchema = z.enum([
  "agy",
  "openai",
  "anthropic",
  "claude",
  "codex",
]);
export type ResolvedEngine = z.infer<typeof ResolvedEngineSchema>;

export const optimizerSettingsSchema = z.object({
  preset: OptimizationPresetSchema.default("auto"),
  targetModelFamily: TargetModelFamilySchema.default("auto"),
  outputLanguage: OutputLanguageSchema.default("auto"),
  enableWorkspaceContext: z.boolean().default(true),
  blockSuspectedSecrets: z.boolean().default(true),
  autoCleanCliSessions: z.boolean().default(true),
  showPreviewModal: z.boolean().default(false),
  showPresetSelectorInComposer: z.boolean().default(false),
  showSidebarShortcut: z.boolean().default(false),
  engine: OptimizerEngineSchema.default("auto"),
  model: z.string().default(""),
  apiBaseUrl: z.string().default(""),
  apiKeyEnv: z.string().default("OPENAI_API_KEY"),
  customInstructions: z.string().default(""),
  timeoutSeconds: z.number().int().min(10).max(180).default(45),
});

export type OptimizerSettings = z.infer<typeof optimizerSettingsSchema>;

export const optimizerSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 3,
  schema: optimizerSettingsSchema,
  migrate(values) {
    if (!values || typeof values !== "object") return {};
    const record = values as Record<string, unknown>;
    return {
      ...record,
      targetModelFamily: record.targetModelFamily ?? "auto",
      enableWorkspaceContext: record.enableWorkspaceContext ?? true,
      blockSuspectedSecrets: record.blockSuspectedSecrets ?? true,
      autoCleanCliSessions: record.autoCleanCliSessions ?? true,
      showSidebarShortcut: record.showSidebarShortcut ?? false,
    };
  },
});

export const PRESET_OPTIONS: ReadonlyArray<{
  value: OptimizationPreset;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "auto",
    label: "智能识别（推荐）",
    shortLabel: "智能",
    description: "自动识别任务类型，短问题保持精炼不套模板，复杂工程任务按需结构化",
  },
  {
    value: "coding",
    label: "工程研发（Karpathy · 验证闭环）",
    shortLabel: "研发",
    description: "歧义先问、外科手术式最小改动、绑定可执行测试/检查闭环",
  },
  {
    value: "plan-first",
    label: "先方案后动手（Explore → Plan）",
    shortLabel: "先规划",
    description: "先只读调研输出方案、影响面与风险，确认后再改码",
  },
  {
    value: "ambitious",
    label: "端到端高目标（闭环验收）",
    shortLabel: "高目标",
    description: "不只做表面补丁，明确提出端到端目标态与全自动验证护栏",
  },
  {
    value: "bugfix",
    label: "故障排障（取证 · 根因 · 回归）",
    shortLabel: "排障",
    description: "先只读取证、区分事实/假设/根因、最小修复与回归验证",
  },
  {
    value: "spec",
    label: "架构 / 方案设计",
    shortLabel: "方案",
    description: "梳理背景目标、核心边界、2-3 个实现方案权衡与分步交付标准",
  },
  {
    value: "concise",
    label: "精简提纯（去歧义）",
    shortLabel: "精简",
    description: "不拉长篇幅，只消除口语歧义、改正面表述并明确输出格式",
  },
];

export const TARGET_MODEL_OPTIONS: ReadonlyArray<{
  value: TargetModelFamily;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "auto",
    label: "自动适配（跟随当前会话引擎）",
    shortLabel: "自动",
    description: "自动识别当前输入框的 Claude / Codex / Gemini 引擎并匹配官方写法",
  },
  {
    value: "claude",
    label: "Claude Code（正面表达 · Check 闭环）",
    shortLabel: "Claude",
    description: "收敛强压措辞防过度触发，用正面指令 + Explore/Plan/Code + 可执行检查",
  },
  {
    value: "codex",
    label: "OpenAI Codex（严守边界 · 防加戏）",
    shortLabel: "Codex",
    description: "去掉 CoT 废话，重点锁死 Scope/Non-goals 防 Feature Creep 与命令验证",
  },
  {
    value: "gemini",
    label: "Gemini / Antigravity（Brief + 硬规格）",
    shortLabel: "Gemini",
    description: "不写手动 CoT 引导，采用简明意图 + 硬技术规格与端到端目标态",
  },
];

export const ENGINE_OPTIONS: ReadonlyArray<{
  value: OptimizerEngine;
  label: string;
  defaultModel: string;
}> = [
  {
    value: "auto",
    label: "自动选择（优先 API，其次本机可用 CLI）",
    defaultModel: "",
  },
  {
    value: "openai",
    label: "OpenAI 兼容 HTTP API（最快 · 无本地留存）",
    defaultModel: "gpt-4o-mini",
  },
  {
    value: "anthropic",
    label: "Anthropic Messages HTTP API（快 · 无本地留存）",
    defaultModel: "claude-sonnet-4-5",
  },
  {
    value: "agy",
    label: "Antigravity CLI（原生 Schema · 自动清会话）",
    defaultModel: "gemini-4-hydrogen-low",
  },
  {
    value: "claude",
    label: "Claude Code CLI（无持久化模式）",
    defaultModel: "haiku",
  },
  {
    value: "codex",
    label: "Codex CLI（stdin 传参）",
    defaultModel: "",
  },
];

export const LANGUAGE_OPTIONS: ReadonlyArray<{
  value: OutputLanguage;
  label: string;
}> = [
  { value: "auto", label: "跟随原输入语言" },
  { value: "zh-CN", label: "强制简体中文" },
  { value: "en", label: "强制 English" },
];
