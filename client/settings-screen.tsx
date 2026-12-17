import { type PluginSurfaceProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import {
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { testEngineRpc } from "../shared/contracts";
import {
  ENGINE_OPTIONS,
  LANGUAGE_OPTIONS,
  PRESET_OPTIONS,
  TARGET_MODEL_OPTIONS,
  type OptimizationPreset,
  type OptimizerEngine,
  type OptimizerSettings,
  type OutputLanguage,
  type TargetModelFamily,
  optimizerSettings,
} from "../shared/settings";

export function OptimizerSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(optimizerSettings);
  const testEngine = useRpc(testEngineRpc);
  const toast = useToast();

  const [modelDraft, setModelDraft] = useState("");
  const [baseUrlDraft, setBaseUrlDraft] = useState("");
  const [apiKeyEnvDraft, setApiKeyEnvDraft] = useState("");
  const [customRulesDraft, setCustomRulesDraft] = useState("");
  const [timeoutDraft, setTimeoutDraft] = useState("45");
  const [testing, setTesting] = useState(false);

  const syncedValues = settings.status === "ready" ? settings.values : null;

  useEffect(() => {
    if (!syncedValues) return;
    setModelDraft(syncedValues.model);
    setBaseUrlDraft(syncedValues.apiBaseUrl);
    setApiKeyEnvDraft(syncedValues.apiKeyEnv);
    setCustomRulesDraft(syncedValues.customInstructions);
    setTimeoutDraft(String(syncedValues.timeoutSeconds));
  }, [syncedValues]);

  const sm = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const padding = layout.compact ? 16 : 24;

  if (settings.status === "loading") {
    return (
      <View style={{ flex: 1, padding, backgroundColor: theme.colors.surface0 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: base }}>
          正在加载设置…
        </Text>
      </View>
    );
  }

  if (settings.status === "error") {
    return (
      <View style={{ flex: 1, padding, backgroundColor: theme.colors.surface0, gap: 12 }}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: base }}>
          读取设置失败：{settings.error}
        </Text>
        <SettingsCard>
          <SettingsAction
            label="重新加载"
            actionLabel="重试"
            onPress={() => void settings.reload()}
          />
        </SettingsCard>
      </View>
    );
  }

  if (settings.status === "invalid") {
    return (
      <View style={{ flex: 1, padding, backgroundColor: theme.colors.surface0, gap: 12 }}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: base }}>
          当前配置格式无效：{settings.error}
        </Text>
        <SettingsCard>
          <SettingsAction
            label="恢复默认配置"
            hint="重置为插件默认参数"
            actionLabel="重置"
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </View>
    );
  }

  const values = settings.values;
  const revision = settings.revision;

  async function savePatch(patch: Partial<OptimizerSettings>, successMessage?: string) {
    const ok = await settings.save({ ...values, ...patch }, revision);
    if (!ok) {
      toast.error(settings.saveError ?? "保存失败，请重试");
      return;
    }
    if (successMessage) {
      toast.show(successMessage, { variant: "success" });
    }
  }

  async function handleEngineChange(nextEngine: OptimizerEngine) {
    const presetEngine = ENGINE_OPTIONS.find((item) => item.value === nextEngine);
    const defaultModel = presetEngine?.defaultModel ?? "";
    const defaultEnv = nextEngine === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY";
    setModelDraft(defaultModel);
    if (nextEngine === "openai" || nextEngine === "anthropic") {
      setApiKeyEnvDraft(defaultEnv);
    }
    await savePatch(
      {
        engine: nextEngine,
        model: defaultModel,
        ...(nextEngine === "openai" || nextEngine === "anthropic"
          ? { apiKeyEnv: defaultEnv }
          : {}),
      },
      `已切换优化引擎为 ${nextEngine}`,
    );
  }

  async function handleSaveAdvanced() {
    const parsedTimeout = Number.parseInt(timeoutDraft.trim(), 10);
    const timeoutSeconds =
      Number.isFinite(parsedTimeout) && parsedTimeout >= 10 && parsedTimeout <= 180
        ? parsedTimeout
        : values.timeoutSeconds;

    await savePatch(
      {
        model: modelDraft.trim(),
        apiBaseUrl: baseUrlDraft.trim(),
        apiKeyEnv: apiKeyEnvDraft.trim() || "OPENAI_API_KEY",
        customInstructions: customRulesDraft.trim(),
        timeoutSeconds,
      },
      "优化器参数已保存",
    );
  }

  async function handleTestConnection() {
    setTesting(true);
    try {
      const result = await testEngine({});
      if (result.ok) {
        toast.show(`${result.message}（${(result.durationMs / 1000).toFixed(1)}s）`, {
          variant: "success",
        });
      } else {
        toast.error(result.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setTesting(false);
    }
  }

  const needsHttpConfig = values.engine === "openai" || values.engine === "anthropic";
  const hasUnsavedText =
    modelDraft.trim() !== values.model ||
    baseUrlDraft.trim() !== values.apiBaseUrl ||
    apiKeyEnvDraft.trim() !== values.apiKeyEnv ||
    customRulesDraft.trim() !== values.customInstructions ||
    timeoutDraft.trim() !== String(values.timeoutSeconds);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding, gap: 20 }}
    >
      <SettingsSection title="优化策略与模型适配">
        <SettingsCard>
          <SettingsSelect<OptimizationPreset>
            label="默认优化范式"
            hint="融合 Karpathy、Tibo、Lauren Tan、Claude Code、Codex 与 Gemini 实践"
            value={values.preset}
            options={PRESET_OPTIONS.map((item) => ({
              value: item.value,
              label: item.label,
            }))}
            disabled={settings.saving}
            onValueChange={(preset) => void savePatch({ preset })}
          />
          <SettingsSelect<TargetModelFamily>
            label="目标模型风格适配"
            hint="自动模式会根据当前输入框选中的 Claude / Codex / Gemini 引擎自动匹配官方写法"
            value={values.targetModelFamily}
            options={TARGET_MODEL_OPTIONS.map((item) => ({
              value: item.value,
              label: item.label,
            }))}
            disabled={settings.saving}
            onValueChange={(targetModelFamily) => void savePatch({ targetModelFamily })}
          />
          <SettingsSelect<OutputLanguage>
            label="输出语言"
            hint="默认跟随原输入语言，保留代码与路径标识符"
            value={values.outputLanguage}
            options={LANGUAGE_OPTIONS}
            disabled={settings.saving}
            onValueChange={(outputLanguage) => void savePatch({ outputLanguage })}
          />
          <SettingsSwitch
            label="开启轻量仓库上下文感知"
            hint="仅读取 AGENTS.md / CLAUDE.md 摘要、构建测试命令与 git status，不扫描全仓"
            value={values.enableWorkspaceContext}
            disabled={settings.saving}
            onValueChange={(enableWorkspaceContext) =>
              void savePatch({ enableWorkspaceContext })
            }
          />
          <SettingsSwitch
            label="输入框应用前弹出预览确认"
            hint="开启后可查看优化要点与关键缺口填空；关闭时直接替换并提供一键「撤回」"
            value={values.showPreviewModal}
            disabled={settings.saving}
            onValueChange={(showPreviewModal) => void savePatch({ showPreviewModal })}
          />
          <SettingsSwitch
            label="在输入框工具栏显示模式切换器"
            hint="开启后可直接在原生输入框旁切换 7 种范式"
            value={values.showPresetSelectorInComposer}
            disabled={settings.saving}
            onValueChange={(showPresetSelectorInComposer) =>
              void savePatch({ showPresetSelectorInComposer })
            }
          />
          <SettingsSwitch
            label="在左侧栏顶部显示快捷优化入口"
            hint="默认关闭以保持侧边栏简洁；如需在 Bots 等非原生输入框页面随时调用可开启"
            value={values.showSidebarShortcut}
            disabled={settings.saving}
            onValueChange={(showSidebarShortcut) => void savePatch({ showSidebarShortcut })}
          />
          <SettingsSwitch
            label="发送前拦截疑似敏感凭证"
            hint="检测到私钥头、AK/SK、sk-/ghp_ Token 或 Bearer 凭证时自动阻止外发"
            value={values.blockSuspectedSecrets}
            disabled={settings.saving}
            onValueChange={(blockSuspectedSecrets) => void savePatch({ blockSuspectedSecrets })}
          />
          <SettingsSwitch
            label="自动清理本机 CLI 临时会话"
            hint="使用 agy CLI 优化完成后自动删除本次临时会话日志，避免在本地堆积"
            value={values.autoCleanCliSessions}
            disabled={settings.saving}
            onValueChange={(autoCleanCliSessions) => void savePatch({ autoCleanCliSessions })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="优化引擎配置">
        <SettingsCard>
          <SettingsSelect<OptimizerEngine>
            label="后端引擎"
            hint="自动模式优先使用已配置环境变量的 HTTP API（最快且无本地落盘），否则自动选用本机可用 CLI"
            value={values.engine}
            options={ENGINE_OPTIONS.map((item) => ({
              value: item.value,
              label: item.label,
            }))}
            disabled={settings.saving}
            onValueChange={(nextEngine) => void handleEngineChange(nextEngine)}
          />
          <SettingsInput
            key={`model-${values.engine}-${values.model}`}
            label="模型名称"
            hint="例如 gemini-4-hydrogen-low、gpt-4o-mini、haiku"
            initialValue={modelDraft}
            placeholder="留空则使用引擎默认模型"
            onChangeText={setModelDraft}
          />
          {needsHttpConfig ? (
            <>
              <SettingsInput
                key={`url-${values.engine}-${values.apiBaseUrl}`}
                label="API Base URL"
                hint="OpenAI 兼容或 Anthropic 兼容网关地址"
                initialValue={baseUrlDraft}
                placeholder={
                  values.engine === "anthropic"
                    ? "https://api.anthropic.com/v1"
                    : "https://api.openai.com/v1"
                }
                onChangeText={setBaseUrlDraft}
              />
              <SettingsInput
                key={`env-${values.engine}-${values.apiKeyEnv}`}
                label="API Key 环境变量名"
                hint="守护进程从该环境变量读取密钥，避免在配置中明文保存"
                initialValue={apiKeyEnvDraft}
                placeholder={
                  values.engine === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY"
                }
                onChangeText={setApiKeyEnvDraft}
              />
            </>
          ) : null}
          <SettingsInput
            key={`timeout-${values.timeoutSeconds}`}
            label="超时时间（秒）"
            hint="范围 10 ~ 180 秒，默认 45 秒"
            initialValue={timeoutDraft}
            placeholder="45"
            onChangeText={setTimeoutDraft}
          />
          <SettingsInput
            key={`rules-${values.customInstructions}`}
            label="附加偏好规则（可选）"
            hint="每次优化附带的个人风格要求（请勿填写密钥、内网地址或客户数据）"
            initialValue={customRulesDraft}
            placeholder="例如：输出保持克制，需求开发默认补充验收标准"
            onChangeText={setCustomRulesDraft}
          />
          <SettingsAction
            label="保存引擎与规则改动"
            hint={hasUnsavedText ? "有未保存的文本修改" : "当前文本配置已同步"}
            actionLabel={settings.saving ? "保存中…" : "保存"}
            disabled={settings.saving || !hasUnsavedText}
            onPress={() => void handleSaveAdvanced()}
          />
          <SettingsAction
            label="测试优化引擎连通性"
            hint="向当前已保存的引擎发送一次轻量连通性校验"
            actionLabel={testing ? "测试中…" : "测试连接"}
            disabled={testing || settings.saving}
            onPress={() => void handleTestConnection()}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="快捷键与重置">
        <SettingsCard>
          <SettingsAction
            label="恢复默认设置"
            hint="将所有选项重置为初始默认值（可在 Settings → Shortcuts 自定义快捷键 Mod+Shift+E）"
            actionLabel="重置"
            disabled={settings.saving}
            onPress={() => {
              void settings.reset().then((ok) => {
                if (ok) toast.show("已恢复默认设置", { variant: "info" });
              });
            }}
          />
        </SettingsCard>
      </SettingsSection>

      {settings.saveError ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: sm }}>
          {settings.saveError}
        </Text>
      ) : null}
    </ScrollView>
  );
}
