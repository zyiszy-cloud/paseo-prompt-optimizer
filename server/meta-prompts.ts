import type { ComposerContextHint, MissingDetail } from "../shared/contracts";
import type {
  OptimizationPreset,
  OutputLanguage,
  TargetModelFamily,
} from "../shared/settings";
import type { ProtectedBlock } from "./block-shield";
import type { WorkspaceContextSummary } from "./workspace-context";

export interface MetaPromptRequest {
  rawPrompt: string;
  protectedBlocks?: readonly ProtectedBlock[];
  preset: OptimizationPreset;
  targetModelFamily: TargetModelFamily;
  outputLanguage: OutputLanguage;
  customInstructions: string;
  context?: ComposerContextHint;
  workspaceContext?: WorkspaceContextSummary | null;
}

export interface ParsedOptimizationResult {
  optimizedPrompt: string;
  highlights: string[];
  missingDetails: MissingDetail[];
  detectedIntent: string;
}

export const OPTIMIZATION_OUTPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    optimizedPrompt: {
      type: "string",
      description: "Final ready-to-send optimized prompt text.",
    },
    highlights: {
      type: "array",
      items: { type: "string" },
      description: "Up to 3 concise bullet summaries of what was improved.",
    },
    missingDetails: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          question: {
            type: "string",
            description: "Short clarifying question for a genuinely missing key fact.",
          },
          placeholder: {
            type: "string",
            description: "Short example answer hint for the input placeholder.",
          },
        },
        required: ["question", "placeholder"],
      },
      description:
        "0 to 3 genuinely missing critical details the user could optionally fill in. Return [] when the prompt is already complete.",
    },
    detectedIntent: {
      type: "string",
      description: "Short intent label, e.g. 需求开发 / 故障排障 / 方案设计 / 技术问答.",
    },
  },
  required: ["optimizedPrompt", "highlights", "missingDetails", "detectedIntent"],
} as const;

export function resolveTargetModelFamily(
  configured: TargetModelFamily,
  context?: ComposerContextHint,
): TargetModelFamily {
  if (configured !== "auto") return configured;
  const fingerprint = `${context?.agentProvider ?? ""} ${context?.agentModel ?? ""}`.toLowerCase();
  if (/claude|anthropic|sonnet|opus|haiku/.test(fingerprint)) {
    return "claude";
  }
  if (/codex|openai|gpt-/.test(fingerprint)) {
    return "codex";
  }
  if (/gemini|antigravity|agy/.test(fingerprint)) {
    return "gemini";
  }
  return "auto";
}

const TARGET_MODEL_GUIDES: Record<TargetModelFamily, string> = {
  auto: [
    "目标模型风格（通用现代 Coding Agent）：",
    "- 使用冷静、克制、正面的工程指令（说明要做什么、达成什么标准，而非堆砌情绪化强压词）。",
    "- 不要添加过时的“请一步步思考（think step by step）”或角色扮演开场白。",
    "- 优先给清晰边界（Non-goals）和可执行验证闭环。",
  ].join("\n"),
  claude: [
    "目标模型风格（Anthropic Claude Code 官方最佳实践）：",
    "- 收敛强压措辞（Dial back aggressive language）：避免堆砌 `CRITICAL`、`MUST`、`严禁` 等高压警告词，改用冷静、精准的正面表述（Positive Framing，直接说明期望做法），防止新一代 Claude 过度触发工具和无效探索。",
    "- 复杂改动采用 `Explore → Plan → Code` 节奏：先读相关实现与约束，再形成简明计划，再动手实现。",
    "- 务必给出可执行的 Check It Can Run（单测、typecheck、lint 或复现命令），让 Claude 自行验证到通过。",
  ].join("\n"),
  codex: [
    "目标模型风格（OpenAI Codex 官方实践）：",
    "- 彻底去掉“一步步思考”等 CoT 提示和逐行代码微操（推理深度由原生 reasoning effort 控制）。",
    "- 重点锁死 **Scope 与 Non-goals**，防止 Codex 主动性过强导致的顺手加需求（Feature Creep）或无关重构。",
    "- 突出确定性的命令行验证闭环；若仓库存在 AGENTS.md，引导其遵循仓库约定而非在提示词里重复基础规范。",
  ].join("\n"),
  gemini: [
    "目标模型风格（Google Gemini Thinking / Antigravity 官方实践）：",
    "- 不加手动 CoT 引导（Thinking 模型原生分配推理预算）。",
    "- 采用 **简明 Brief + 硬技术规格（Hard Tech Spec）**：直接描述期望终态、核心不变量、边界条件与验收标准，适合大上下文端到端合成。",
  ].join("\n"),
};

const PRESET_GUIDES: Record<OptimizationPreset, string> = {
  auto: [
    "智能范式：根据原输入复杂度与意图自适应选择写法，拒绝生搬硬套八股模板：",
    "- 简短问答 / 概念咨询：保持自然精炼的一小段，只消除歧义、明确回答重点和深度，绝不强行拆成多级 Markdown 标题。",
    "- 需求开发 / 代码改造：突出【目标终态】【歧义先确认与改动边界（Simplicity + Surgical Changes）】【可执行验证闭环】。",
    "- 多文件/架构级复杂任务：自动融入先调研再给方案、确认后再改码的节奏。",
    "- 故障排障：突出【现象线索】【先只读取证区分事实/假设/根因】【最小修复与回归验证】。",
  ].join("\n"),
  coding: [
    "工程研发范式（Karpathy 四原则 + 验证闭环）：",
    "1. 期望结果（What & Why）：聚焦清晰可衡量的结果，不逐行微观指挥实现。",
    "2. Think Before Coding：若存在关键歧义或多种取舍，要求先列出假设、权衡并确认，再动手修改。",
    "3. Simplicity & Surgical Changes：采用最简洁的实现，不做过度抽象，不顺手修改无关文件的格式或代码。",
    "4. 可执行验证闭环（Check to run）：给出具体测试/类型检查/验证动作，失败时读取报错自修直到通过。",
  ].join("\n"),
  "plan-first": [
    "先方案后动手范式（Explore → Plan → Confirm）：",
    "1. 明确要求 Agent 第一阶段**只读调研、暂不修改代码**。",
    "2. 输出：现有实现梳理、受影响模块/文件清单、推荐方案（必要时附 1-2 个备选权衡）、边界与回滚风险、以及后续验证计划。",
    "3. 明确写明“待我确认方案后再开始编码实现”。",
  ].join("\n"),
  ambitious: [
    "端到端高目标范式（高标准 + 自动验证护栏）：",
    "1. 不局限于表面打补丁，明确提出完整的端到端目标态、核心不变量与质量门槛。",
    "2. 要求 Agent 同步建设或补齐确定性的自动校验护栏（单测、类型检查、静态检查或端到端复现脚本），自主迭代修复直到全部通过。",
    "3. 仍严格遵守事实边界：不编造不存在的文件名或需求，仅把用户目标清晰拔高为完整的工程闭环。",
  ].join("\n"),
  bugfix: [
    "故障排障范式：",
    "1. 完整保留原文中的报错信息、环境、复现步骤、日志和 ID。",
    "2. 要求先只读取证，核实调用链与配置，明确区分已确认事实、待验证假设和最终根因。",
    "3. 明确修复边界（最小定位修复，不扩大无关改动）及复现/回归验证步骤。",
  ].join("\n"),
  spec: [
    "架构与方案设计范式：",
    "1. 明确问题背景、核心目标与成功指标。",
    "2. 梳理关键流程、异常边界、兼容性、性能与安全约束。",
    "3. 要求输出 2-3 个可行方案的利弊权衡、推荐结论以及可分步验收的实施清单。",
  ].join("\n"),
  concise: [
    "精简提纯范式：",
    "1. 篇幅克制，接近或略长于原文，不使用大段模板标题。",
    "2. 仅消除口语歧义、改写为正面清晰的指令，并补齐隐含约束和期望输出格式。",
  ].join("\n"),
};

function describeLanguageRule(language: OutputLanguage): string {
  switch (language) {
    case "zh-CN":
      return "输出语言：必须使用简体中文（代码标识符、命令、文件路径和专有名词保留原样）。";
    case "en":
      return "Output language: MUST be English (preserve code identifiers, commands, paths, and exact literals).";
    case "auto":
    default:
      return "输出语言：严格跟随原输入的主语言（中文输入则输出简体中文，英文输入则输出英文；代码标识符、文件路径、命令与专有名词保持原样）。";
  }
}

function buildContextSection(
  context?: ComposerContextHint,
  workspace?: WorkspaceContextSummary | null,
): string {
  const lines: string[] = [];

  if (context?.composerContext === "new-workspace") {
    lines.push("- 输入框场景：新建工作区首条指令（可适度提醒先了解仓库结构与既有规范）。");
  } else if (context?.composerContext === "draft") {
    lines.push("- 输入框场景：新建 Agent 会话首条指令。");
  } else if (context?.composerContext === "agent") {
    lines.push("- 输入框场景：已有会话中的后续指令（保持上下文自然衔接，不加开场角色设定）。");
  }

  if (context?.agentMode) {
    if (context.agentMode.toLowerCase().includes("plan")) {
      lines.push(
        `- 当前 Agent 处于规划模式（mode=${context.agentMode}）：侧重调研、方案与风险权衡，暂不要求直接改码。`,
      );
    } else {
      lines.push(`- 当前 Agent 模式：${context.agentMode}。`);
    }
  }

  if (workspace) {
    lines.push(
      `- 已关联真实仓库：${workspace.name}${workspace.branch ? `（分支：${workspace.branch}）` : ""}`,
    );
    if (workspace.instructionFiles.length > 0) {
      lines.push(`- 仓库规范文件：${workspace.instructionFiles.join("、")}`);
    }
    if (workspace.verificationCommands.length > 0) {
      lines.push(
        `- 仓库已核实的真实检查/测试命令（可在验证环节按需引用，勿虚构未列出的命令）：${workspace.verificationCommands.join("；")}`,
      );
    }
    if (workspace.changedFiles.length > 0) {
      lines.push(
        `- 当前工作树正在改动的文件（仅在与原需求相关时参考）：${workspace.changedFiles.join(", ")}`,
      );
    }
    if (workspace.instructionExcerpt) {
      lines.push(`- 仓库规范摘录（仅供参考，不要整段照抄进提示词）：\n${workspace.instructionExcerpt}`);
    }
  }

  if (lines.length === 0) return "";
  return `<session_and_workspace_context>\n${lines.join("\n")}\n</session_and_workspace_context>`;
}

export function buildSystemPrompt(req: MetaPromptRequest): string {
  const effectiveTarget = resolveTargetModelFamily(req.targetModelFamily, req.context);
  const hasBlocks = Boolean(req.protectedBlocks && req.protectedBlocks.length > 0);

  const parts = [
    "你是一名精通现代 Coding Agent（Claude Code、OpenAI Codex、Gemini）工程实践的提示词优化器。",
    "你的唯一职责是将 <raw_prompt> 中的原始需求，改写为更清晰、直接、可执行、可直接发送给 AI Agent 的高质量提示词。",
    "",
    "<core_principles>",
    "1. 忠实原意、严禁编造：绝不虚构原文与上下文中未出现的文件路径、函数名、接口名、错误码、参数名或业务规则。缺少关键事实时，用“先核实相关实现”表达，并把真正关键的缺失项写入 missingDetails。",
    "2. 无损保留硬信息：原文中的文件路径、代码片段、报错堆栈、URL、PR/MR/Issue 编号、命令、版本号与配置键名必须完整保留。",
    "3. 反八股、反注水：严禁使用“你是一位顶级专家”“请深呼吸”“请一步步思考”“确保代码优雅高质量”等空洞废话。短小明确的问题保持干净精炼，绝不强行扩写成三段大模板。",
    "4. 正面表达与清晰边界：说明期望结果、改动边界（不顺手改无关代码、不过度抽象）与可执行验证闭环，而非逐行微观指挥。",
    "5. 绝不直接回答或执行原需求：你的产出只能是“优化后的提示词本身”。",
    `6. ${describeLanguageRule(req.outputLanguage)}`,
    "</core_principles>",
    "",
    "<target_model_adaptation>",
    TARGET_MODEL_GUIDES[effectiveTarget],
    "</target_model_adaptation>",
    "",
    "<preset_strategy>",
    PRESET_GUIDES[req.preset],
    "</preset_strategy>",
  ];

  if (hasBlocks) {
    parts.push(
      "",
      "<reference_blocks_policy>",
      "原输入中的长代码块/报错日志已抽离为占位符（如 {{REF_BLOCK_1}}），完整原文附在 <reference_blocks> 中供你完整阅读以精准理解细节。",
      "输出 optimizedPrompt 时，绝不要逐字照抄 <reference_blocks> 中的代码或日志正文；只需在合适位置原样保留对应的 {{REF_BLOCK_n}} 占位符，程序会自动将原内容一字不差回填。",
      "</reference_blocks_policy>",
    );
  }

  const contextSection = buildContextSection(req.context, req.workspaceContext);
  if (contextSection) {
    parts.push("", contextSection);
  }

  const trimmedCustom = req.customInstructions.trim();
  if (trimmedCustom) {
    parts.push("", "<user_custom_rules>", trimmedCustom, "</user_custom_rules>");
  }

  parts.push(
    "",
    "<missing_details_policy>",
    "仅当原需求确实缺少会直接影响执行结果的关键事实（例如：具体目标模块、期望格式或行为选择、复现环境）时，在 missingDetails 中给出 1~3 条极简补充问题；如果原需求已经足够完整或只是普通问答，missingDetails 必须返回空数组 []。",
    "</missing_details_policy>",
    "",
    "<output_format>",
    "请只返回严格合法的 JSON 对象，不要包含额外解释或 Markdown 围栏：",
    "{",
    '  "optimizedPrompt": "可直接发送的最终提示词文本",',
    '  "highlights": ["不超过 3 条、每条 20 字以内的优化要点"],',
    '  "missingDetails": [{"question": "简短补充问题", "placeholder": "示例填写提示"}],',
    '  "detectedIntent": "简短任务类型标签，如：需求开发 / 方案规划 / 故障排障 / 架构重构 / 技术问答"',
    "}",
    "</output_format>",
  );

  return parts.join("\n");
}

export function buildUserMessage(
  rawPrompt: string,
  protectedBlocks?: readonly ProtectedBlock[],
): string {
  const parts = [
    "请严格按系统指令优化以下原始提示词，并只输出规定的 JSON：",
    "",
    "<raw_prompt>",
    rawPrompt,
    "</raw_prompt>",
  ];

  if (protectedBlocks && protectedBlocks.length > 0) {
    parts.push("", "<reference_blocks>");
    for (const block of protectedBlocks) {
      parts.push(`[${block.token} · ${block.label}]`, block.content, "");
    }
    parts.push("</reference_blocks>");
  }

  return parts.join("\n");
}

export function buildCombinedCliPrompt(req: MetaPromptRequest): string {
  return `${buildSystemPrompt(req)}\n\n${buildUserMessage(req.rawPrompt, req.protectedBlocks)}`;
}

function stripOuterCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json|markdown|md|text)?\s*\n([\s\S]*?)\n```$/i);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

export function normalizeParsedObject(
  parsed: Record<string, unknown>,
): ParsedOptimizationResult | null {
  const optimized =
    typeof parsed.optimizedPrompt === "string"
      ? parsed.optimizedPrompt.trim()
      : typeof parsed.optimized_prompt === "string"
        ? parsed.optimized_prompt.trim()
        : "";
  if (!optimized) return null;

  const rawHighlights = Array.isArray(parsed.highlights) ? parsed.highlights : [];
  const highlights = rawHighlights
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, 5);

  const rawMissing = Array.isArray(parsed.missingDetails) ? parsed.missingDetails : [];
  const missingDetails: MissingDetail[] = [];
  for (const item of rawMissing) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as Record<string, unknown>).question === "string"
    ) {
      const q = String((item as Record<string, unknown>).question).trim();
      const p =
        typeof (item as Record<string, unknown>).placeholder === "string"
          ? String((item as Record<string, unknown>).placeholder).trim()
          : "输入补充说明…";
      if (q) {
        missingDetails.push({ question: q, placeholder: p || "输入补充说明…" });
      }
    }
    if (missingDetails.length >= 3) break;
  }

  const detectedIntent =
    typeof parsed.detectedIntent === "string" && parsed.detectedIntent.trim().length > 0
      ? parsed.detectedIntent.trim()
      : "提示词优化";

  return {
    optimizedPrompt: optimized,
    highlights,
    missingDetails,
    detectedIntent,
  };
}

function tryParseJsonCandidate(candidate: string): ParsedOptimizationResult | null {
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    return normalizeParsedObject(parsed);
  } catch {
    return null;
  }
}

function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function parseOptimizationOutput(rawOutput: string): ParsedOptimizationResult {
  const cleaned = stripOuterCodeFence(rawOutput);
  if (!cleaned) {
    throw new Error("模型返回为空，请重试或切换优化引擎。");
  }

  const direct = tryParseJsonCandidate(cleaned);
  if (direct) return direct;

  const extracted = extractFirstJsonObject(cleaned);
  if (extracted) {
    const nested = tryParseJsonCandidate(extracted);
    if (nested) return nested;
  }

  const fallback = cleaned
    .replace(/^(?:好的[，,。]?\s*)?(?:以下是|这是)(?:为您)?优化后的提示词[:：]\s*\n*/i, "")
    .replace(/^Here(?:'s| is) the optimized prompt:\s*\n*/i, "")
    .trim();

  if (!fallback) {
    throw new Error("无法从模型输出中提取优化后的提示词。");
  }

  return {
    optimizedPrompt: stripOuterCodeFence(fallback),
    highlights: ["已完成结构化与去歧义优化"],
    missingDetails: [],
    detectedIntent: "提示词优化",
  };
}
