import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createOptimizeHandler, createTestEngineHandler } from "./server/optimize";
import { optimizePromptRpc, testEngineRpc } from "./shared/contracts";
import { optimizerSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(optimizerSettings);
  server.handle(optimizePromptRpc, createOptimizeHandler(settings));
  server.handle(testEngineRpc, createTestEngineHandler(settings));
  return () => {};
}
