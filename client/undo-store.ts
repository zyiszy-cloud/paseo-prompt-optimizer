import { useSyncExternalStore } from "react";
import type { MissingDetail } from "../shared/contracts";
import type { OptimizationPreset, TargetModelFamily } from "../shared/settings";

export interface OptimizationHistoryItem {
  id: string;
  createdAt: number;
  originalPrompt: string;
  optimizedPrompt: string;
  highlights: string[];
  missingDetails: MissingDetail[];
  detectedIntent: string;
  presetUsed: OptimizationPreset;
  targetModelUsed: TargetModelFamily;
  workspaceUsed: string | null;
  durationMs: number;
}

export interface SelectedWorkspaceTarget {
  id: string;
  name: string;
  directory: string;
  branch: string | null;
}

interface WorkbenchDraftState {
  inputText: string;
  presetOverride: OptimizationPreset | null;
  targetModelOverride: TargetModelFamily | null;
  selectedWorkspace: SelectedWorkspaceTarget | null;
  lastResult: OptimizationHistoryItem | null;
  editedOutput: string;
  history: OptimizationHistoryItem[];
}

const MAX_UNDO_ENTRIES = 24;
const MAX_HISTORY_ITEMS = 12;

const undoMap = new Map<string, string>();
const listeners = new Set<() => void>();
let snapshotVersion = 0;

const workbenchState: WorkbenchDraftState = {
  inputText: "",
  presetOverride: null,
  targetModelOverride: null,
  selectedWorkspace: null,
  lastResult: null,
  editedOutput: "",
  history: [],
};

function emit() {
  snapshotVersion += 1;
  for (const listener of listeners) {
    listener();
  }
}

export function recordOptimizationUndo(optimizedPrompt: string, originalPrompt: string): void {
  if (!optimizedPrompt || optimizedPrompt === originalPrompt) {
    return;
  }
  undoMap.delete(optimizedPrompt);
  undoMap.set(optimizedPrompt, originalPrompt);
  while (undoMap.size > MAX_UNDO_ENTRIES) {
    const oldestKey = undoMap.keys().next().value;
    if (oldestKey === undefined) break;
    undoMap.delete(oldestKey);
  }
  emit();
}

export function consumeOptimizationUndo(currentPrompt: string): string | null {
  const original = undoMap.get(currentPrompt);
  if (original === undefined) {
    return null;
  }
  undoMap.delete(currentPrompt);
  emit();
  return original;
}

export function peekOptimizationUndo(currentPrompt: string): string | null {
  return undoMap.get(currentPrompt) ?? null;
}

export function setWorkbenchInput(text: string): void {
  if (workbenchState.inputText === text) return;
  workbenchState.inputText = text;
  emit();
}

export function setWorkbenchPresetOverride(preset: OptimizationPreset | null): void {
  if (workbenchState.presetOverride === preset) return;
  workbenchState.presetOverride = preset;
  emit();
}

export function setWorkbenchTargetModelOverride(target: TargetModelFamily | null): void {
  if (workbenchState.targetModelOverride === target) return;
  workbenchState.targetModelOverride = target;
  emit();
}

export function setWorkbenchSelectedWorkspace(target: SelectedWorkspaceTarget | null): void {
  if (workbenchState.selectedWorkspace?.id === target?.id) return;
  workbenchState.selectedWorkspace = target;
  emit();
}

export function setWorkbenchEditedOutput(text: string): void {
  if (workbenchState.editedOutput === text) return;
  workbenchState.editedOutput = text;
  emit();
}

export function recordWorkbenchResult(
  item: Omit<OptimizationHistoryItem, "id" | "createdAt">,
): void {
  const entry: OptimizationHistoryItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };
  workbenchState.lastResult = entry;
  workbenchState.editedOutput = entry.optimizedPrompt;
  workbenchState.history = [entry, ...workbenchState.history].slice(0, MAX_HISTORY_ITEMS);
  emit();
}

export function loadHistoryItem(item: OptimizationHistoryItem): void {
  workbenchState.inputText = item.originalPrompt;
  workbenchState.lastResult = item;
  workbenchState.editedOutput = item.optimizedPrompt;
  workbenchState.presetOverride = item.presetUsed;
  workbenchState.targetModelOverride = item.targetModelUsed;
  emit();
}

export function clearWorkbenchDraft(): void {
  workbenchState.inputText = "";
  workbenchState.lastResult = null;
  workbenchState.editedOutput = "";
  emit();
}

export function clearWorkbenchHistory(): void {
  if (workbenchState.history.length === 0) return;
  workbenchState.history = [];
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return snapshotVersion;
}

export function useOptimizationUndo(currentPrompt: string): string | null {
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return peekOptimizationUndo(currentPrompt);
}

export function useWorkbenchState(): Readonly<WorkbenchDraftState> {
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return workbenchState;
}
