import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  OptimizePromptControl,
  PresetSelectControl,
  UndoOptimizeControl,
} from "./client/composer-controls";
import {
  PromptOptimizerComposerPill,
  PromptOptimizerSidebarItem,
  PromptOptimizerWorkbenchScreen,
} from "./client/quick-optimizer";
import { OptimizerSettingsScreen } from "./client/settings-screen";
import { recordOptimizationUndo } from "./client/undo-store";
import { optimizePromptRpc } from "./shared/contracts";

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  // Native Paseo composer toolbar controls (Agent / Draft / New workspace)
  cleanups.push(
    client.addComposerItem({
      id: "optimize-prompt",
      Component: OptimizePromptControl,
    }),
  );

  cleanups.push(
    client.addComposerItem({
      id: "undo-optimize",
      Component: UndoOptimizeControl,
    }),
  );

  cleanups.push(
    client.addComposerItem({
      id: "preset-select",
      Component: PresetSelectControl,
    }),
  );

  // Composer pill above active agent composer: automatically binds workspaceId & agentId
  cleanups.push(
    client.addComposerPillItem({
      id: "prompt-optimizer-pill",
      title: "优化工坊",
      Component: PromptOptimizerComposerPill,
    }),
  );

  // Full-screen workbench + opt-in sidebar shortcut (hidden by default to keep sidebar clean)
  cleanups.push(
    client.addScreen({
      id: "workbench",
      title: "提示词优化",
      Component: PromptOptimizerWorkbenchScreen,
    }),
  );

  cleanups.push(
    client.addSidebarHeaderItem({
      id: "quick-optimizer",
      title: "提示词优化",
      Component: PromptOptimizerSidebarItem,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "settings",
      title: "提示词优化",
      icon: "Sparkles",
      Component: OptimizerSettingsScreen,
    }),
  );

  cleanups.push(
    client.addAction({
      id: "optimize-focused-prompt",
      title: "优化当前输入框提示词",
      icon: "Sparkles",
      context: "agent",
      async run({ agent, workspace, composers, rpc }) {
        const [composer] = composers({ agentId: agent.id });
        if (!composer) {
          throw new Error("未找到当前会话的输入框。");
        }
        const rawPrompt = composer.prompt.trim();
        if (!rawPrompt) {
          throw new Error("请先在输入框输入需求内容。");
        }
        const original = composer.prompt;
        const result = await rpc(optimizePromptRpc, {
          prompt: rawPrompt,
          context: {
            composerContext: composer.context,
            agentProvider: composer.agent.provider,
            agentModel: composer.agent.model,
            agentMode: composer.agent.mode,
            workspaceDirectory: workspace.directory,
            workspaceName: workspace.title || workspace.name,
            workspaceBranch: workspace.branch,
          },
        });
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
          // Ignore focus error if the agent tab closed during optimization.
        }
      },
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "optimize-focused-prompt",
      combo: "Mod+Shift+E",
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "optimize-focused-prompt-cmd",
      action: "optimize-focused-prompt",
      keywords: ["prompt", "optimize", "enhance", "提示词", "优化"],
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-workbench-cmd",
      title: "打开提示词优化工作台",
      icon: "Sparkles",
      context: "global",
      keywords: ["prompt", "optimizer", "workbench", "提示词", "优化", "工作台"],
      onSelect({ openScreen }) {
        openScreen({ screenId: "workbench" });
      },
    }),
  );

  return () => {
    for (const cleanup of cleanups.reverse()) {
      cleanup();
    }
  };
}
