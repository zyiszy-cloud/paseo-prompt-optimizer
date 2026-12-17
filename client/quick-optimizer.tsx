import {
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginPopoverProps,
  type PluginScreenProps,
  type PluginSidebarItemProps,
  type WorkspaceRef,
  useComposers,
  useRpc,
  useSettings,
  useWorkspace,
  useWorkspaces,
} from "@getpaseo/plugin/client";
import {
  ComposerPill,
  Icon,
  ScrollView,
  SidebarRow,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type MissingDetail, optimizePromptRpc } from "../shared/contracts";
import {
  PRESET_OPTIONS,
  TARGET_MODEL_OPTIONS,
  type OptimizationPreset,
  type TargetModelFamily,
  optimizerSettings,
  optimizerSettingsSchema,
} from "../shared/settings";
import {
  type SelectedWorkspaceTarget,
  clearWorkbenchDraft,
  clearWorkbenchHistory,
  loadHistoryItem,
  recordOptimizationUndo,
  recordWorkbenchResult,
  setWorkbenchEditedOutput,
  setWorkbenchInput,
  setWorkbenchPresetOverride,
  setWorkbenchSelectedWorkspace,
  setWorkbenchTargetModelOverride,
  useWorkbenchState,
} from "./undo-store";

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatTargetLabel(target: TargetModelFamily): string {
  const match = TARGET_MODEL_OPTIONS.find((item) => item.value === target);
  return match?.shortLabel ?? target;
}

function WorkspaceContextChip({
  workspaceRef,
  selectedId,
  onToggle,
  theme,
}: {
  workspaceRef: WorkspaceRef;
  selectedId: string | null;
  onToggle: (target: SelectedWorkspaceTarget | null) => void;
  theme: PluginPopoverProps["theme"];
}) {
  const ws = useWorkspace(workspaceRef, (item) => ({
    id: item.id,
    name: item.title || item.name,
    directory: item.directory,
    branch: item.branch,
  }));

  if (!ws) return null;
  const selected = ws.id === selectedId;
  const sm = theme.fontSize?.sm ?? 12;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onToggle(selected ? null : ws)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.accent : theme.colors.surface1,
      }}
    >
      <Icon
        name="FolderGit2"
        size={12}
        color={selected ? theme.colors.accentForeground : theme.colors.foregroundMuted}
      />
      <Text
        numberOfLines={1}
        style={{
          maxWidth: 130,
          color: selected ? theme.colors.accentForeground : theme.colors.foregroundMuted,
          fontSize: sm,
          fontWeight: selected ? "600" : "400",
        }}
      >
        {ws.name}
      </Text>
    </Pressable>
  );
}

function WorkspaceSelectorBar({
  selectedId,
  onSelect,
  theme,
  compact,
}: {
  selectedId: string | null;
  onSelect: (target: SelectedWorkspaceTarget | null) => void;
  theme: PluginPopoverProps["theme"];
  compact?: boolean;
}) {
  const workspaceRefs = useWorkspaces({
    where: (ws) => !ws.background && !ws.archivingAt,
  });
  const sm = theme.fontSize?.sm ?? 12;

  if (workspaceRefs.length === 0) return null;
  const visibleRefs = workspaceRefs.slice(0, compact ? 4 : 8);

  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
        仓库上下文（选填 · 自动读取测试命令与当前改动文件）
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {visibleRefs.map((ref) => (
          <WorkspaceContextChip
            key={`${ref.hostId}:${ref.id}`}
            workspaceRef={ref}
            selectedId={selectedId}
            onToggle={onSelect}
            theme={theme}
          />
        ))}
      </View>
    </View>
  );
}

function MissingDetailsCard({
  missingDetails,
  optimizing,
  onSubmitAnswers,
  theme,
}: {
  missingDetails: readonly MissingDetail[];
  optimizing: boolean;
  onSubmitAnswers: (answers: Record<number, string>) => void;
  theme: PluginPopoverProps["theme"];
}) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const sm = theme.fontSize?.sm ?? 12;

  useEffect(() => {
    setAnswers({});
  }, [missingDetails]);

  if (missingDetails.length === 0) return null;

  const hasAnyAnswer = Object.values(answers).some((val) => val.trim().length > 0);

  return (
    <View
      style={{
        padding: 10,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="HelpCircle" size={14} color={theme.colors.statusWarning} />
        <Text
          style={{
            color: theme.colors.foreground,
            fontSize: sm,
            fontWeight: "600",
          }}
        >
          可补充的关键信息（选填，合并后一次拉满）
        </Text>
      </View>

      {missingDetails.map((detail, idx) => (
        <View key={`${idx}-${detail.question}`} style={{ gap: 4 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
            {idx + 1}. {detail.question}
          </Text>
          <TextInput
            value={answers[idx] ?? ""}
            onChangeText={(text) => setAnswers((prev) => ({ ...prev, [idx]: text }))}
            placeholder={detail.placeholder}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
              color: theme.colors.foreground,
              fontSize: sm,
            }}
          />
        </View>
      ))}

      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <Pressable
          accessibilityRole="button"
          disabled={optimizing || !hasAnyAnswer}
          onPress={() => onSubmitAnswers(answers)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 6,
            backgroundColor: theme.colors.accent,
            opacity: optimizing || !hasAnyAnswer ? 0.45 : 1,
          }}
        >
          <Icon name="RefreshCw" size={12} color={theme.colors.accentForeground} />
          <Text
            style={{
              color: theme.colors.accentForeground,
              fontSize: sm,
              fontWeight: "600",
            }}
          >
            合并补充并重优化
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function useOptimizerRunner() {
  const optimizePrompt = useRpc(optimizePromptRpc);
  const settingsState = useSettings(optimizerSettings);
  const workbench = useWorkbenchState();
  const [focusedComposer] = useComposers({ focused: true });
  const toast = useToast();
  const [optimizing, setOptimizing] = useState(false);

  const settings = useMemo(
    () =>
      settingsState.status === "ready"
        ? settingsState.values
        : optimizerSettingsSchema.parse({}),
    [settingsState],
  );

  const activePreset: OptimizationPreset = workbench.presetOverride ?? settings.preset;
  const activeTargetModel: TargetModelFamily =
    workbench.targetModelOverride ?? settings.targetModelFamily;

  async function runOptimize(overridePrompt?: string) {
    const raw = (overridePrompt ?? workbench.inputText).trim();
    if (!raw) {
      toast.show("请先输入或粘贴需要优化的需求", { variant: "warning" });
      return;
    }
    if (optimizing) return;

    setOptimizing(true);
    try {
      const ws = settings.enableWorkspaceContext ? workbench.selectedWorkspace : null;
      const result = await optimizePrompt({
        prompt: raw,
        preset: activePreset,
        targetModelFamily: activeTargetModel,
        context: {
          composerContext: focusedComposer?.context,
          agentProvider: focusedComposer?.agent.provider ?? null,
          agentModel: focusedComposer?.agent.model ?? null,
          agentMode: focusedComposer?.agent.mode ?? null,
          workspaceDirectory: ws?.directory ?? null,
          workspaceName: ws?.name ?? null,
          workspaceBranch: ws?.branch ?? null,
        },
      });
      recordWorkbenchResult({
        originalPrompt: raw,
        optimizedPrompt: result.optimizedPrompt,
        highlights: result.highlights,
        missingDetails: result.missingDetails,
        detectedIntent: result.detectedIntent,
        presetUsed: result.presetUsed,
        targetModelUsed: result.targetModelUsed,
        workspaceUsed: result.workspaceUsed,
        durationMs: result.durationMs,
      });
      toast.show(
        `优化完成（${result.detectedIntent} · ${formatDuration(result.durationMs)}）`,
        { variant: "success" },
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setOptimizing(false);
    }
  }

  async function handleMergeMissingDetails(answers: Record<number, string>) {
    const last = workbench.lastResult;
    if (!last) return;
    const filledLines = last.missingDetails
      .map((item, idx) => {
        const answer = (answers[idx] ?? "").trim();
        return answer ? `- ${item.question}：${answer}` : null;
      })
      .filter((line): line is string => line !== null);

    if (filledLines.length === 0) return;

    const mergedPrompt = `${workbench.inputText.trim()}\n\n补充信息：\n${filledLines.join("\n")}`;
    setWorkbenchInput(mergedPrompt);
    await runOptimize(mergedPrompt);
  }

  async function handleCopy(afterCopy?: () => void) {
    const text = workbench.editedOutput.trim();
    if (!text) return;
    try {
      await copyText(text);
      toast.show("已复制，可直接粘贴到机器人或会话输入框", { variant: "success" });
      afterCopy?.();
    } catch {
      toast.error("复制失败");
    }
  }

  async function handleApplyToFocused(afterApply?: () => void) {
    const text = workbench.editedOutput.trim();
    if (!text || !focusedComposer) return;
    const original = focusedComposer.prompt;
    focusedComposer.setPrompt(text);
    recordOptimizationUndo(text, original);
    afterApply?.();
    try {
      await focusedComposer.focus({
        selection: { start: text.length, end: text.length },
      });
    } catch {
      // Ignore focus failures if composer is no longer visible.
    }
    toast.show("已填入当前聚焦输入框", { variant: "success" });
  }

  function handleRefineAgain() {
    const text = workbench.editedOutput.trim();
    if (!text) return;
    setWorkbenchInput(text);
    toast.show("已将优化结果载入输入区，可继续补充要求再优化", { variant: "info" });
  }

  return {
    workbench,
    settings,
    activePreset,
    activeTargetModel,
    focusedComposer,
    optimizing,
    runOptimize,
    handleMergeMissingDetails,
    handleCopy,
    handleApplyToFocused,
    handleRefineAgain,
  };
}

export function QuickOptimizerPopover({ theme, close, openScreen }: PluginPopoverProps) {
  const {
    workbench,
    settings,
    activePreset,
    activeTargetModel,
    focusedComposer,
    optimizing,
    runOptimize,
    handleMergeMissingDetails,
    handleCopy,
    handleApplyToFocused,
    handleRefineAgain,
  } = useOptimizerRunner();

  const sm = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const contentSize = theme.fontSize?.content ?? 14;
  const hasOutput = workbench.editedOutput.trim().length > 0;

  return (
    <View
      style={{
        flex: 1,
        minHeight: 0,
        backgroundColor: theme.colors.surface0,
      }}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="Sparkles" size={16} color={theme.colors.accent} />
          <Text style={{ color: theme.colors.foreground, fontSize: base, fontWeight: "600" }}>
            提示词优化
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="展开全屏工作台"
          onPress={() => {
            close();
            openScreen({ screenId: "workbench" });
          }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}
        >
          <Icon name="Maximize2" size={12} color={theme.colors.foregroundMuted} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>全屏</Text>
        </Pressable>
      </View>

      {/* Body */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
        {/* Preset pills */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {PRESET_OPTIONS.map((preset) => {
            const selected = preset.value === activePreset;
            return (
              <Pressable
                key={preset.value}
                accessibilityRole="button"
                onPress={() => setWorkbenchPresetOverride(preset.value)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected ? theme.colors.accent : theme.colors.surface1,
                }}
              >
                <Text
                  style={{
                    color: selected
                      ? theme.colors.accentForeground
                      : theme.colors.foregroundMuted,
                    fontSize: sm,
                    fontWeight: selected ? "600" : "400",
                  }}
                >
                  {preset.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Target model adaptation pills */}
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>适配:</Text>
          {TARGET_MODEL_OPTIONS.map((opt) => {
            const selected = opt.value === activeTargetModel;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                onPress={() => setWorkbenchTargetModelOverride(opt.value)}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface0,
                }}
              >
                <Text
                  style={{
                    color: selected ? theme.colors.foreground : theme.colors.foregroundMuted,
                    fontSize: sm,
                    fontWeight: selected ? "600" : "400",
                  }}
                >
                  {opt.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Optional workspace context */}
        {settings.enableWorkspaceContext ? (
          <WorkspaceSelectorBar
            selectedId={workbench.selectedWorkspace?.id ?? null}
            onSelect={setWorkbenchSelectedWorkspace}
            theme={theme}
            compact
          />
        ) : null}

        {/* Raw input */}
        <View style={{ gap: 4 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
              输入原始需求
            </Text>
            {workbench.inputText.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={clearWorkbenchDraft}
                style={{ paddingHorizontal: 4, paddingVertical: 2 }}
              >
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>清空</Text>
              </Pressable>
            ) : null}
          </View>
          <TextInput
            multiline
            value={workbench.inputText}
            onChangeText={setWorkbenchInput}
            placeholder="输入或粘贴需求，例如：为登录接口新增限流保护并补充单元测试…"
            placeholderTextColor={theme.colors.foregroundMuted}
            textAlignVertical="top"
            style={{
              minHeight: 82,
              maxHeight: 140,
              padding: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
              color: theme.colors.foreground,
              fontSize: contentSize,
              lineHeight: Math.round(contentSize * 1.4),
            }}
          />
        </View>

        {/* Result section */}
        {workbench.lastResult ? (
          <View style={{ gap: 8 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 6,
              }}
            >
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: sm,
                  fontWeight: "600",
                }}
              >
                优化结果（可微调）
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                {workbench.lastResult.detectedIntent} ·{" "}
                {formatTargetLabel(workbench.lastResult.targetModelUsed)}
                {workbench.lastResult.workspaceUsed
                  ? ` · ${workbench.lastResult.workspaceUsed}`
                  : ""}{" "}
                · {formatDuration(workbench.lastResult.durationMs)}
              </Text>
            </View>

            {workbench.lastResult.highlights.length > 0 ? (
              <View
                style={{
                  padding: 8,
                  borderRadius: 8,
                  backgroundColor: theme.colors.surface1,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  gap: 2,
                }}
              >
                {workbench.lastResult.highlights.map((item, idx) => (
                  <Text
                    key={`${idx}-${item}`}
                    style={{ color: theme.colors.foregroundMuted, fontSize: sm }}
                  >
                    • {item}
                  </Text>
                ))}
              </View>
            ) : null}

            <TextInput
              multiline
              value={workbench.editedOutput}
              onChangeText={setWorkbenchEditedOutput}
              textAlignVertical="top"
              style={{
                minHeight: 120,
                padding: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                color: theme.colors.foreground,
                fontSize: contentSize,
                lineHeight: Math.round(contentSize * 1.45),
              }}
            />

            <MissingDetailsCard
              missingDetails={workbench.lastResult.missingDetails}
              optimizing={optimizing}
              onSubmitAnswers={(answers) => void handleMergeMissingDetails(answers)}
              theme={theme}
            />
          </View>
        ) : null}
      </ScrollView>

      {/* Footer actions */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderTopWidth: 1,
          borderTopColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {hasOutput ? (
            <>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCopy(close)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                }}
              >
                <Icon name="Copy" size={14} color={theme.colors.foreground} />
                <Text style={{ color: theme.colors.foreground, fontSize: sm, fontWeight: "600" }}>
                  复制
                </Text>
              </Pressable>

              {focusedComposer ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleApplyToFocused(close)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                  }}
                >
                  <Icon name="ArrowUpRight" size={14} color={theme.colors.foreground} />
                  <Text style={{ color: theme.colors.foreground, fontSize: sm }}>填入</Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={handleRefineAgain}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 7,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                }}
              >
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>再精修</Text>
              </Pressable>
            </>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={optimizing || workbench.inputText.trim().length === 0}
          onPress={() => void runOptimize()}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 8,
            backgroundColor: theme.colors.accent,
            opacity: optimizing || workbench.inputText.trim().length === 0 ? 0.5 : 1,
          }}
        >
          <Icon name="Sparkles" size={14} color={theme.colors.accentForeground} />
          <Text
            style={{
              color: theme.colors.accentForeground,
              fontSize: sm,
              fontWeight: "600",
            }}
          >
            {optimizing ? "优化中…" : "优化"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function PromptOptimizerSidebarItem({
  currentScreen,
  openPopover,
}: PluginSidebarItemProps) {
  const settingsState = useSettings(optimizerSettings);
  if (settingsState.status !== "ready" || !settingsState.values.showSidebarShortcut) {
    return null;
  }
  return (
    <SidebarRow
      icon="Sparkles"
      label="提示词优化"
      active={currentScreen?.screenId === "workbench"}
      onPress={() => openPopover(QuickOptimizerPopover)}
    />
  );
}

function AgentComposerOptimizerPopover({
  theme,
  host,
  layout,
  close,
  openScreen,
  workspaceId,
  agentId,
}: PluginComposerPillPopoverProps) {
  const [composer] = useComposers({ agentId });
  const workspace = useWorkspace(workspaceId, (item) => ({
    id: item.id,
    name: item.title || item.name,
    directory: item.directory,
    branch: item.branch,
  }));

  useEffect(() => {
    if (workspace) {
      setWorkbenchSelectedWorkspace(workspace);
    }
  }, [workspace?.id, workspace?.directory, workspace?.branch, workspace?.name]);

  useEffect(() => {
    if (composer?.prompt.trim()) {
      setWorkbenchInput(composer.prompt);
    }
    // Only seed from the agent composer when the popover opens for this agent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  return (
    <QuickOptimizerPopover
      theme={theme}
      host={host}
      layout={layout}
      close={close}
      openScreen={openScreen}
    />
  );
}

export function PromptOptimizerComposerPill({
  agentId,
  openPopover,
}: PluginComposerPillItemProps) {
  const [composer] = useComposers({ agentId });
  const hasDraft = Boolean(composer?.prompt.trim());
  if (!hasDraft) {
    return null;
  }
  return (
    <ComposerPill
      icon="Sparkles"
      label="优化工坊"
      title="结合当前仓库上下文优化提示词，支持范式切换与缺口快填"
      onPress={() => openPopover(AgentComposerOptimizerPopover)}
    />
  );
}

export function PromptOptimizerWorkbenchScreen({ theme, layout }: PluginScreenProps) {
  const {
    workbench,
    settings,
    activePreset,
    activeTargetModel,
    focusedComposer,
    optimizing,
    runOptimize,
    handleMergeMissingDetails,
    handleCopy,
    handleApplyToFocused,
    handleRefineAgain,
  } = useOptimizerRunner();

  const sm = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const lg = theme.fontSize?.lg ?? 18;
  const contentSize = theme.fontSize?.content ?? 14;
  const padding = layout.compact ? 16 : 24;
  const activePresetMeta = PRESET_OPTIONS.find((item) => item.value === activePreset);
  const activeTargetMeta = TARGET_MODEL_OPTIONS.find((item) => item.value === activeTargetModel);
  const hasOutput = workbench.editedOutput.trim().length > 0;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding, gap: 16 }}
    >
      {/* Title & preset bar */}
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="Sparkles" size={20} color={theme.colors.accent} />
          <Text style={{ color: theme.colors.foreground, fontSize: lg, fontWeight: "700" }}>
            提示词优化工作台
          </Text>
        </View>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
          {activePresetMeta?.description} · {activeTargetMeta?.description}
        </Text>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {PRESET_OPTIONS.map((preset) => {
            const selected = preset.value === activePreset;
            return (
              <Pressable
                key={preset.value}
                accessibilityRole="button"
                onPress={() => setWorkbenchPresetOverride(preset.value)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected ? theme.colors.accent : theme.colors.surface1,
                }}
              >
                <Text
                  style={{
                    color: selected
                      ? theme.colors.accentForeground
                      : theme.colors.foreground,
                    fontSize: sm,
                    fontWeight: selected ? "600" : "400",
                  }}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>目标模型风格：</Text>
          {TARGET_MODEL_OPTIONS.map((opt) => {
            const selected = opt.value === activeTargetModel;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                onPress={() => setWorkbenchTargetModelOverride(opt.value)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
                }}
              >
                <Text
                  style={{
                    color: selected ? theme.colors.foreground : theme.colors.foregroundMuted,
                    fontSize: sm,
                    fontWeight: selected ? "600" : "400",
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {settings.enableWorkspaceContext ? (
          <WorkspaceSelectorBar
            selectedId={workbench.selectedWorkspace?.id ?? null}
            onSelect={setWorkbenchSelectedWorkspace}
            theme={theme}
          />
        ) : null}
      </View>

      {/* Main editor panes */}
      <View
        style={{
          flexDirection: layout.compact ? "column" : "row",
          gap: 16,
          alignItems: "stretch",
        }}
      >
        {/* Left: raw prompt */}
        <View
          style={{
            flex: 1,
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            gap: 10,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: base, fontWeight: "600" }}>
              原始需求
            </Text>
            {workbench.inputText.length > 0 ? (
              <Pressable accessibilityRole="button" onPress={clearWorkbenchDraft}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>清空</Text>
              </Pressable>
            ) : null}
          </View>

          <TextInput
            multiline
            value={workbench.inputText}
            onChangeText={setWorkbenchInput}
            placeholder="在这里输入你的原始想法、需求、报错现象或任务草稿…"
            placeholderTextColor={theme.colors.foregroundMuted}
            textAlignVertical="top"
            style={{
              minHeight: layout.compact ? 150 : 260,
              padding: 12,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
              color: theme.colors.foreground,
              fontSize: contentSize,
              lineHeight: Math.round(contentSize * 1.45),
            }}
          />

          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <Pressable
              accessibilityRole="button"
              disabled={optimizing || workbench.inputText.trim().length === 0}
              onPress={() => void runOptimize()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 16,
                paddingVertical: 9,
                borderRadius: 8,
                backgroundColor: theme.colors.accent,
                opacity: optimizing || workbench.inputText.trim().length === 0 ? 0.5 : 1,
              }}
            >
              <Icon name="Sparkles" size={15} color={theme.colors.accentForeground} />
              <Text
                style={{
                  color: theme.colors.accentForeground,
                  fontSize: base,
                  fontWeight: "600",
                }}
              >
                {optimizing ? "正在优化…" : "一键优化提示词"}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Right: optimized result */}
        <View
          style={{
            flex: 1,
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface1,
            gap: 10,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 6,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: base, fontWeight: "600" }}>
              优化结果
            </Text>
            {workbench.lastResult ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                {workbench.lastResult.detectedIntent} ·{" "}
                {formatTargetLabel(workbench.lastResult.targetModelUsed)}
                {workbench.lastResult.workspaceUsed
                  ? ` · ${workbench.lastResult.workspaceUsed}`
                  : ""}{" "}
                · {formatDuration(workbench.lastResult.durationMs)}
              </Text>
            ) : null}
          </View>

          {workbench.lastResult && workbench.lastResult.highlights.length > 0 ? (
            <View
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: theme.colors.surface0,
                borderWidth: 1,
                borderColor: theme.colors.border,
                gap: 4,
              }}
            >
              {workbench.lastResult.highlights.map((item, idx) => (
                <Text
                  key={`${idx}-${item}`}
                  style={{ color: theme.colors.foregroundMuted, fontSize: sm }}
                >
                  • {item}
                </Text>
              ))}
            </View>
          ) : null}

          <TextInput
            multiline
            value={workbench.editedOutput}
            onChangeText={setWorkbenchEditedOutput}
            placeholder="点击「一键优化提示词」后结果会显示在这里，可直接编辑微调…"
            placeholderTextColor={theme.colors.foregroundMuted}
            textAlignVertical="top"
            style={{
              minHeight: layout.compact ? 180 : 260,
              padding: 12,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface0,
              color: theme.colors.foreground,
              fontSize: contentSize,
              lineHeight: Math.round(contentSize * 1.45),
            }}
          />

          {workbench.lastResult ? (
            <MissingDetailsCard
              missingDetails={workbench.lastResult.missingDetails}
              optimizing={optimizing}
              onSubmitAnswers={(answers) => void handleMergeMissingDetails(answers)}
              theme={theme}
            />
          ) : null}

          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <Pressable
              accessibilityRole="button"
              disabled={!hasOutput}
              onPress={handleRefineAgain}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface0,
                opacity: hasOutput ? 1 : 0.45,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: sm }}>载入左栏继续精修</Text>
            </Pressable>

            {focusedComposer ? (
              <Pressable
                accessibilityRole="button"
                disabled={!hasOutput}
                onPress={() => void handleApplyToFocused()}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface0,
                  opacity: hasOutput ? 1 : 0.45,
                }}
              >
                <Text style={{ color: theme.colors.foreground, fontSize: sm }}>
                  填入当前会话输入框
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={!hasOutput}
              onPress={() => void handleCopy()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 8,
                backgroundColor: theme.colors.accent,
                opacity: hasOutput ? 1 : 0.45,
              }}
            >
              <Icon name="Copy" size={14} color={theme.colors.accentForeground} />
              <Text
                style={{
                  color: theme.colors.accentForeground,
                  fontSize: sm,
                  fontWeight: "600",
                }}
              >
                一键复制
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Recent history */}
      {workbench.history.length > 0 ? (
        <View style={{ gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm, fontWeight: "600" }}>
              本次会话最近优化记录（仅存内存，点击回看）
            </Text>
            <Pressable accessibilityRole="button" onPress={clearWorkbenchHistory}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>清空历史</Text>
            </Pressable>
          </View>
          <View style={{ gap: 8 }}>
            {workbench.history.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => loadHistoryItem(item)}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor:
                    workbench.lastResult?.id === item.id
                      ? theme.colors.accent
                      : theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  gap: 4,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: sm,
                      fontWeight: "600",
                    }}
                  >
                    {item.detectedIntent} · {formatTargetLabel(item.targetModelUsed)}
                    {item.workspaceUsed ? ` · ${item.workspaceUsed}` : ""}
                  </Text>
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                    {formatDuration(item.durationMs)}
                  </Text>
                </View>
                <Text
                  numberOfLines={2}
                  style={{ color: theme.colors.foregroundMuted, fontSize: sm }}
                >
                  {item.originalPrompt}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}
