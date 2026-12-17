import {
  type PluginComposerItemProps,
  useComposer,
  useRpc,
  useSettings,
} from "@getpaseo/plugin/client";
import {
  Action,
  Icon,
  Modal,
  ScrollView,
  Select,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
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
  consumeOptimizationUndo,
  recordOptimizationUndo,
  useOptimizationUndo,
} from "./undo-store";

interface PreviewState {
  originalPrompt: string;
  optimizedPrompt: string;
  highlights: string[];
  missingDetails: MissingDetail[];
  detectedIntent: string;
  targetModelUsed: TargetModelFamily;
  durationMs: number;
}

function formatSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatTargetLabel(target: TargetModelFamily): string {
  return TARGET_MODEL_OPTIONS.find((item) => item.value === target)?.shortLabel ?? target;
}

export function OptimizePromptControl({ theme, layout }: PluginComposerItemProps) {
  const composer = useComposer();
  const optimizePrompt = useRpc(optimizePromptRpc);
  const settingsState = useSettings(optimizerSettings);
  const toast = useToast();
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [editedPrompt, setEditedPrompt] = useState("");
  const [showOriginal, setShowOriginal] = useState(false);
  const [gapAnswers, setGapAnswers] = useState<Record<number, string>>({});
  const [reoptimizing, setReoptimizing] = useState(false);

  const settings = useMemo(
    () =>
      settingsState.status === "ready"
        ? settingsState.values
        : optimizerSettingsSchema.parse({}),
    [settingsState],
  );

  const hasPrompt = composer.prompt.trim().length > 0;
  const sm = theme.fontSize?.sm ?? 12;
  const base = theme.fontSize?.base ?? 14;
  const contentSize = theme.fontSize?.content ?? 14;

  async function runRpcForPrompt(promptText: string) {
    return optimizePrompt({
      prompt: promptText,
      preset: settings.preset,
      targetModelFamily: settings.targetModelFamily,
      context: {
        composerContext: composer.context,
        agentProvider: composer.agent.provider,
        agentModel: composer.agent.model,
        agentMode: composer.agent.mode,
      },
    });
  }

  async function handleOptimize() {
    const rawPrompt = composer.prompt.trim();
    if (!rawPrompt) {
      toast.show("请先在输入框输入需求内容", { variant: "warning" });
      return;
    }

    const result = await runRpcForPrompt(rawPrompt);

    if (settings.showPreviewModal) {
      setEditedPrompt(result.optimizedPrompt);
      setShowOriginal(false);
      setGapAnswers({});
      setPreview({
        originalPrompt: composer.prompt,
        optimizedPrompt: result.optimizedPrompt,
        highlights: result.highlights,
        missingDetails: result.missingDetails,
        detectedIntent: result.detectedIntent,
        targetModelUsed: result.targetModelUsed,
        durationMs: result.durationMs,
      });
      return;
    }

    const original = composer.prompt;
    composer.setPrompt(result.optimizedPrompt);
    recordOptimizationUndo(result.optimizedPrompt, original);
    try {
      await composer.focus({
        selection: {
          start: result.optimizedPrompt.length,
          end: result.optimizedPrompt.length,
        },
      });
    } catch {
      // Composer may have lost visibility while optimization was in flight.
    }
    const intentPrefix = result.detectedIntent ? `${result.detectedIntent} · ` : "";
    const targetPrefix =
      result.targetModelUsed !== "auto" ? `${formatTargetLabel(result.targetModelUsed)} · ` : "";
    toast.show(
      `提示词已优化（${intentPrefix}${targetPrefix}${formatSeconds(result.durationMs)}），可点「撤回」还原`,
      { variant: "success" },
    );
  }

  async function handleReoptimizeWithAnswers() {
    if (!preview || reoptimizing) return;
    const filledLines = preview.missingDetails
      .map((item, idx) => {
        const answer = (gapAnswers[idx] ?? "").trim();
        return answer ? `- ${item.question}：${answer}` : null;
      })
      .filter((line): line is string => line !== null);
    if (filledLines.length === 0) return;

    const merged = `${preview.originalPrompt.trim()}\n\n补充信息：\n${filledLines.join("\n")}`;
    setReoptimizing(true);
    try {
      const result = await runRpcForPrompt(merged);
      setEditedPrompt(result.optimizedPrompt);
      setGapAnswers({});
      setPreview({
        originalPrompt: preview.originalPrompt,
        optimizedPrompt: result.optimizedPrompt,
        highlights: result.highlights,
        missingDetails: result.missingDetails,
        detectedIntent: result.detectedIntent,
        targetModelUsed: result.targetModelUsed,
        durationMs: result.durationMs,
      });
      toast.show(`已合并补充并重新优化（${formatSeconds(result.durationMs)}）`, {
        variant: "success",
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setReoptimizing(false);
    }
  }

  async function handleApplyPreview() {
    if (!preview) return;
    const finalPrompt = editedPrompt.trim();
    if (!finalPrompt) {
      toast.show("优化后的提示词不能为空", { variant: "warning" });
      return;
    }
    composer.setPrompt(finalPrompt);
    recordOptimizationUndo(finalPrompt, preview.originalPrompt);
    setPreview(null);
    try {
      await composer.focus({
        selection: { start: finalPrompt.length, end: finalPrompt.length },
      });
    } catch {
      // Ignore focus error if user switched screens.
    }
    toast.show("已应用优化后的提示词", { variant: "success" });
  }

  async function handleCopyPreview() {
    const text = editedPrompt.trim();
    if (!text) return;
    try {
      await copyText(text);
      toast.show("已复制到剪贴板", { variant: "success" });
    } catch {
      toast.error("复制失败");
    }
  }

  const hasAnyGapAnswer = Object.values(gapAnswers).some((val) => val.trim().length > 0);

  return (
    <>
      <Action
        title="优化"
        icon="Sparkles"
        disabled={!hasPrompt}
        onPress={handleOptimize}
      />

      {preview ? (
        <Modal
          title="提示词优化预览"
          icon={<Icon name="Sparkles" size={18} color={theme.colors.accent} />}
          open={true}
          onOpenChange={(open) => {
            if (!open) setPreview(null);
          }}
        >
          <Modal.Content scrollable={false}>
            <View style={{ flex: 1, minHeight: 0, gap: 12 }}>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 6,
                    backgroundColor: theme.colors.surface2,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                  }}
                >
                  <Text style={{ color: theme.colors.foreground, fontSize: sm }}>
                    {preview.detectedIntent}
                  </Text>
                </View>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                  适配 {formatTargetLabel(preview.targetModelUsed)} · 耗时{" "}
                  {formatSeconds(preview.durationMs)}
                </Text>
              </View>

              {preview.highlights.length > 0 ? (
                <View
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    backgroundColor: theme.colors.surface1,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: sm,
                      fontWeight: "600",
                    }}
                  >
                    优化要点
                  </Text>
                  {preview.highlights.map((item, idx) => (
                    <Text
                      key={`${idx}-${item}`}
                      style={{ color: theme.colors.foreground, fontSize: sm }}
                    >
                      • {item}
                    </Text>
                  ))}
                </View>
              ) : null}

              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: sm,
                    fontWeight: "600",
                  }}
                >
                  优化结果（可直接微调）
                </Text>
                <TextInput
                  multiline
                  value={editedPrompt}
                  onChangeText={setEditedPrompt}
                  textAlignVertical="top"
                  style={{
                    minHeight: layout.compact ? 150 : 210,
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

                {preview.missingDetails.length > 0 ? (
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
                    <Text
                      style={{
                        color: theme.colors.foreground,
                        fontSize: sm,
                        fontWeight: "600",
                      }}
                    >
                      可补充的关键信息（选填）
                    </Text>
                    {preview.missingDetails.map((detail, idx) => (
                      <View key={`${idx}-${detail.question}`} style={{ gap: 4 }}>
                        <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                          {idx + 1}. {detail.question}
                        </Text>
                        <TextInput
                          value={gapAnswers[idx] ?? ""}
                          onChangeText={(text) =>
                            setGapAnswers((prev) => ({ ...prev, [idx]: text }))
                          }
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
                        disabled={reoptimizing || !hasAnyGapAnswer}
                        onPress={() => void handleReoptimizeWithAnswers()}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 6,
                          backgroundColor: theme.colors.accent,
                          opacity: reoptimizing || !hasAnyGapAnswer ? 0.45 : 1,
                        }}
                      >
                        <Text
                          style={{
                            color: theme.colors.accentForeground,
                            fontSize: sm,
                            fontWeight: "600",
                          }}
                        >
                          {reoptimizing ? "重新优化中…" : "合并补充并重优化"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowOriginal((prev) => !prev)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingVertical: 4,
                  }}
                >
                  <Icon
                    name={showOriginal ? "ChevronDown" : "ChevronRight"}
                    size={14}
                    color={theme.colors.foregroundMuted}
                  />
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: sm }}>
                    {showOriginal ? "收起原始输入" : "查看原始输入"}
                  </Text>
                </Pressable>

                {showOriginal ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      backgroundColor: theme.colors.surface1,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <Text
                      selectable
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: sm,
                        lineHeight: Math.round(sm * 1.5),
                      }}
                    >
                      {preview.originalPrompt}
                    </Text>
                  </View>
                ) : null}
              </ScrollView>

              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "flex-end",
                  flexWrap: "wrap",
                  gap: 8,
                  paddingTop: 4,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPreview(null)}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                  }}
                >
                  <Text style={{ color: theme.colors.foreground, fontSize: base }}>取消</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCopyPreview()}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface1,
                  }}
                >
                  <Text style={{ color: theme.colors.foreground, fontSize: base }}>复制</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleApplyPreview()}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 8,
                    backgroundColor: theme.colors.accent,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.accentForeground,
                      fontSize: base,
                      fontWeight: "600",
                    }}
                  >
                    应用到输入框
                  </Text>
                </Pressable>
              </View>
            </View>
          </Modal.Content>
        </Modal>
      ) : null}
    </>
  );
}

export function UndoOptimizeControl() {
  const composer = useComposer();
  const toast = useToast();
  const originalPrompt = useOptimizationUndo(composer.prompt);

  if (originalPrompt === null) {
    return null;
  }

  async function handleUndo() {
    const restored = consumeOptimizationUndo(composer.prompt);
    if (restored === null) return;
    composer.setPrompt(restored);
    try {
      await composer.focus({
        selection: { start: restored.length, end: restored.length },
      });
    } catch {
      // Ignore focus error if composer is no longer visible.
    }
    toast.show("已撤回至优化前的内容", { variant: "info" });
  }

  return <Action title="撤回" icon="Undo2" onPress={handleUndo} />;
}

export function PresetSelectControl() {
  const settingsState = useSettings(optimizerSettings);
  const toast = useToast();

  if (settingsState.status !== "ready" || !settingsState.values.showPresetSelectorInComposer) {
    return null;
  }

  const options = PRESET_OPTIONS.map((preset) => ({
    value: preset.value,
    label: preset.shortLabel,
    description: preset.description,
  }));

  async function handleSelectPreset({ value }: { value: OptimizationPreset }) {
    if (settingsState.status !== "ready") return;
    const saved = await settingsState.save(
      { ...settingsState.values, preset: value },
      settingsState.revision,
    );
    if (!saved) {
      toast.error(settingsState.saveError ?? "保存优化模式失败");
    }
  }

  return (
    <Select
      title="优化模式"
      icon="SlidersHorizontal"
      value={settingsState.values.preset}
      options={options}
      disabled={settingsState.saving}
      onValueChange={handleSelectPreset}
    />
  );
}
