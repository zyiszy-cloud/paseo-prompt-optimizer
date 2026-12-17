import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { execCommand } from "@getpaseo/plugin/server";

export interface WorkspaceContextSummary {
  name: string;
  directory: string;
  branch: string | null;
  verificationCommands: string[];
  changedFiles: string[];
  instructionFiles: string[];
  instructionExcerpt: string | null;
}

const MAX_INSTRUCTION_BYTES = 4096;
const MAX_INSTRUCTION_CHARS = 900;
const MAX_CHANGED_FILES = 12;

async function readHeadText(filePath: string, maxBytes: number): Promise<string | null> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return null;
    const content = await readFile(filePath, "utf8");
    return content.slice(0, maxBytes);
  } catch {
    return null;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

function extractInstructionSummary(raw: string): string {
  const lines = raw
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0 && !line.trim().startsWith("<!--"));
  const joined = lines.slice(0, 28).join("\n");
  if (joined.length <= MAX_INSTRUCTION_CHARS) {
    return joined;
  }
  return `${joined.slice(0, MAX_INSTRUCTION_CHARS).trimEnd()}\n...`;
}

async function detectVerificationCommands(directory: string): Promise<string[]> {
  const commands: string[] = [];

  const pkgRaw = await readHeadText(join(directory, "package.json"), 16384);
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      const priorityKeys = [
        "check",
        "typecheck",
        "test",
        "lint",
        "build",
        "format:check",
      ];
      for (const key of priorityKeys) {
        if (typeof scripts[key] === "string" && scripts[key].trim().length > 0) {
          commands.push(`npm run ${key} (${scripts[key].trim().slice(0, 80)})`);
        }
      }
    } catch {
      // Ignore malformed package.json.
    }
  }

  if (await fileExists(join(directory, "go.mod"))) {
    commands.push("go test ./...");
  }
  if (await fileExists(join(directory, "Cargo.toml"))) {
    commands.push("cargo test");
  }
  if (
    (await fileExists(join(directory, "pyproject.toml"))) ||
    (await fileExists(join(directory, "pytest.ini")))
  ) {
    commands.push("pytest");
  }

  const makefileRaw = await readHeadText(join(directory, "Makefile"), 8192);
  if (makefileRaw) {
    const targets = new Set<string>();
    for (const line of makefileRaw.split("\n")) {
      const match = line.match(/^([a-zA-Z0-9_.-]+):(?:\s|$)/);
      if (!match) continue;
      const target = match[1];
      if (/^(test|unit|lint|check|build|vet|verify|e2e)/i.test(target)) {
        targets.add(`make ${target}`);
      }
    }
    for (const cmd of Array.from(targets).slice(0, 4)) {
      commands.push(cmd);
    }
  }

  return Array.from(new Set(commands)).slice(0, 8);
}

async function readGitSummary(directory: string): Promise<{
  branch: string | null;
  changedFiles: string[];
}> {
  try {
    const [branchRes, statusRes] = await Promise.all([
      execCommand("git", ["branch", "--show-current"], {
        cwd: directory,
        timeout: 1500,
        maxBuffer: 64 * 1024,
      }).catch(() => ({ stdout: "", stderr: "" })),
      execCommand("git", ["status", "--short"], {
        cwd: directory,
        timeout: 2000,
        maxBuffer: 256 * 1024,
      }).catch(() => ({ stdout: "", stderr: "" })),
    ]);

    const branch = branchRes.stdout.trim() || null;
    const changedFiles = statusRes.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => line.replace(/^[MADRCU?!]{1,2}\s+/, "").trim())
      .filter((file) => file.length > 0)
      .slice(0, MAX_CHANGED_FILES);

    return { branch, changedFiles };
  } catch {
    return { branch: null, changedFiles: [] };
  }
}

export async function collectWorkspaceContext(
  directory: string,
  fallbackName?: string | null,
  fallbackBranch?: string | null,
): Promise<WorkspaceContextSummary | null> {
  const trimmedDir = directory.trim();
  if (!trimmedDir) return null;

  try {
    const info = await stat(trimmedDir);
    if (!info.isDirectory()) return null;
  } catch {
    return null;
  }

  const [agentsMd, claudeMd, verificationCommands, gitInfo] = await Promise.all([
    readHeadText(join(trimmedDir, "AGENTS.md"), MAX_INSTRUCTION_BYTES),
    readHeadText(join(trimmedDir, "CLAUDE.md"), MAX_INSTRUCTION_BYTES),
    detectVerificationCommands(trimmedDir),
    readGitSummary(trimmedDir),
  ]);

  const instructionFiles: string[] = [];
  if (agentsMd) instructionFiles.push("AGENTS.md");
  if (claudeMd) instructionFiles.push("CLAUDE.md");

  const primaryInstruction = agentsMd ?? claudeMd;
  const instructionExcerpt = primaryInstruction
    ? extractInstructionSummary(primaryInstruction)
    : null;

  return {
    name: fallbackName?.trim() || basename(trimmedDir) || trimmedDir,
    directory: trimmedDir,
    branch: gitInfo.branch ?? fallbackBranch ?? null,
    verificationCommands,
    changedFiles: gitInfo.changedFiles,
    instructionFiles,
    instructionExcerpt,
  };
}
