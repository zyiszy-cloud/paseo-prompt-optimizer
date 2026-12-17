import assert from "node:assert/strict";
import test from "node:test";
import {
  detectSuspectedSecrets,
  extractProtectedBlocks,
  restoreProtectedBlocks,
} from "../server/block-shield.ts";
import {
  OPTIMIZATION_OUTPUT_JSON_SCHEMA,
  buildCombinedCliPrompt,
  buildSystemPrompt,
  normalizeParsedObject,
  parseOptimizationOutput,
  resolveTargetModelFamily,
} from "../server/meta-prompts.ts";

test("resolveTargetModelFamily detects claude, codex, and gemini accurately", () => {
  assert.equal(resolveTargetModelFamily("claude", { agentProvider: "codex" }), "claude");
  assert.equal(resolveTargetModelFamily("auto", { agentProvider: "claude" }), "claude");
  assert.equal(
    resolveTargetModelFamily("auto", {
      agentProvider: "antigravity",
      agentModel: "claude-sonnet-5-5-high",
    }),
    "claude",
  );
  assert.equal(resolveTargetModelFamily("auto", { agentProvider: "codex" }), "codex");
  assert.equal(
    resolveTargetModelFamily("auto", {
      agentProvider: "antigravity",
      agentModel: "gemini-4-neon-high",
    }),
    "gemini",
  );
  assert.equal(resolveTargetModelFamily("auto", {}), "auto");
});

test("buildSystemPrompt adapts instructions per target model family and preset", () => {
  const claudePrompt = buildSystemPrompt({
    rawPrompt: "重构鉴权模块",
    preset: "coding",
    targetModelFamily: "auto",
    outputLanguage: "auto",
    customInstructions: "默认补充回滚方案",
    context: {
      composerContext: "agent",
      agentMode: "plan",
      agentProvider: "claude",
    },
    workspaceContext: {
      name: "demo-repo",
      directory: "/tmp/demo-repo",
      branch: "feat/auth",
      verificationCommands: ["npm run typecheck", "npm test"],
      changedFiles: ["src/auth.ts"],
      instructionFiles: ["AGENTS.md"],
      instructionExcerpt: "Always run npm test before commit.",
    },
  });

  assert.match(claudePrompt, /Dial back aggressive language/);
  assert.match(claudePrompt, /Karpathy/);
  assert.match(claudePrompt, /demo-repo/);
  assert.match(claudePrompt, /npm run typecheck/);
  assert.match(claudePrompt, /src\/auth\.ts/);
  assert.match(claudePrompt, /默认补充回滚方案/);

  const codexPrompt = buildSystemPrompt({
    rawPrompt: "支持多租户配额",
    preset: "plan-first",
    targetModelFamily: "codex",
    outputLanguage: "auto",
    customInstructions: "",
  });
  assert.match(codexPrompt, /Feature Creep/);
  assert.match(codexPrompt, /暂不修改代码/);

  const ambitiousPrompt = buildSystemPrompt({
    rawPrompt: "把测试跑快一点",
    preset: "ambitious",
    targetModelFamily: "gemini",
    outputLanguage: "auto",
    customInstructions: "",
  });
  assert.match(ambitiousPrompt, /高标准/);
  assert.match(ambitiousPrompt, /Hard Tech Spec/);
});

test("extractProtectedBlocks and restoreProtectedBlocks preserve fenced code and raw stack traces", () => {
  const codeBlock = [
    "```ts",
    "export function rateLimit(key: string, limit: number) {",
    "  const count = store.get(key) ?? 0;",
    "  if (count >= limit) throw new Error('Too Many Requests');",
    "  store.set(key, count + 1);",
    "}",
    "```",
  ].join("\n");

  const stackTrace = [
    "ERROR: Unhandled rejection in auth middleware",
    "at verifyToken (src/auth/jwt.ts:42:11)",
    "at authenticate (src/auth/middleware.ts:18:5)",
    "at Layer.handle (node_modules/express/lib/router/layer.js:95:5)",
    "at next (node_modules/express/lib/router/route.js:144:13)",
    "at Route.dispatch (node_modules/express/lib/router/route.js:114:3)",
  ].join("\n");

  const raw = `请排查下面代码和报错：\n\n${codeBlock}\n\n${stackTrace}`;
  const shielded = extractProtectedBlocks(raw);

  assert.equal(shielded.blocks.length, 2);
  assert.match(shielded.maskedPrompt, /\{\{REF_BLOCK_1\}\}/);
  assert.match(shielded.maskedPrompt, /\{\{REF_BLOCK_2\}\}/);

  // Full-read reference blocks must appear in combined CLI prompt
  const combined = buildCombinedCliPrompt({
    rawPrompt: shielded.maskedPrompt,
    protectedBlocks: shielded.blocks,
    preset: "bugfix",
    targetModelFamily: "auto",
    outputLanguage: "auto",
    customInstructions: "",
  });
  assert.match(combined, /<reference_blocks>/);
  assert.match(combined, /verifyToken/);

  // Normal restoration
  const restored = restoreProtectedBlocks(
    "请定位以下报错并修复：\n{{REF_BLOCK_1}}\n\n日志：\n{{REF_BLOCK_2}}",
    shielded.blocks,
  );
  assert.equal(restored.appendedFallbackCount, 0);
  assert.ok(restored.text.includes(codeBlock));
  assert.ok(restored.text.includes(stackTrace));

  // Fallback restoration if model omits a token
  const partialRestored = restoreProtectedBlocks(
    "请定位以下报错并修复：\n{{REF_BLOCK_1}}",
    shielded.blocks,
  );
  assert.equal(partialRestored.appendedFallbackCount, 1);
  assert.ok(partialRestored.text.includes(stackTrace));
});

test("detectSuspectedSecrets flags private keys and tokens without false positives on normal text", () => {
  assert.equal(detectSuspectedSecrets("请帮我优化用户登录限流逻辑").length, 0);
  assert.ok(
    detectSuspectedSecrets("-----BEGIN RSA PRIVATE KEY-----\nMIIE...").some(
      (hit) => hit.kind === "PEM 私钥",
    ),
  );
  assert.ok(
    detectSuspectedSecrets("token=ghp_1234567890abcdef1234567890").some(
      (hit) => hit.kind === "GitHub Personal Access Token",
    ),
  );
  assert.ok(
    detectSuspectedSecrets("key=sk-proj-abcdefghijklmnopqrstuvwxyz123456").some(
      (hit) => hit.kind === "API Secret Key (sk-...)",
    ),
  );
});

test("normalizeParsedObject and parseOptimizationOutput handle missingDetails cleanly", () => {
  const normalized = normalizeParsedObject({
    optimizedPrompt: "在 auth-service 中新增登录接口限流支持。",
    highlights: ["明确验证闭环"],
    missingDetails: [
      { question: "限流状态存储后端？", placeholder: "例如 Redis / 内存" },
      { question: "是否需要同步 E2E 用例？", placeholder: "是 / 否" },
    ],
    detectedIntent: "需求开发",
  });

  assert.ok(normalized);
  assert.equal(normalized.missingDetails.length, 2);
  assert.equal(normalized.missingDetails[0]?.question, "限流状态存储后端？");

  const wrapped = [
    "```json",
    JSON.stringify({
      optimizedPrompt: "先只读取证定位登录 500 根因，再提供最小修复。",
      highlights: ["先只读取证"],
      missingDetails: [],
      detectedIntent: "故障排障",
    }),
    "```",
  ].join("\n");

  const parsed = parseOptimizationOutput(wrapped);
  assert.equal(parsed.detectedIntent, "故障排障");
  assert.deepEqual(parsed.missingDetails, []);
});

test("parseOptimizationOutput falls back cleanly when model returns plain text", () => {
  const result = parseOptimizationOutput(
    "以下是优化后的提示词：\n\n请排查服务启动超时问题，先收集日志与配置再定位根因。",
  );

  assert.equal(
    result.optimizedPrompt,
    "请排查服务启动超时问题，先收集日志与配置再定位根因。",
  );
  assert.deepEqual(result.missingDetails, []);
});

test("OPTIMIZATION_OUTPUT_JSON_SCHEMA requires all top-level keys", () => {
  assert.deepEqual(OPTIMIZATION_OUTPUT_JSON_SCHEMA.required, [
    "optimizedPrompt",
    "highlights",
    "missingDetails",
    "detectedIntent",
  ]);
});
