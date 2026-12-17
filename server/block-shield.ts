export interface ProtectedBlock {
  token: string;
  label: string;
  content: string;
}

export interface ShieldedPrompt {
  maskedPrompt: string;
  blocks: ProtectedBlock[];
}

export interface SecretMatch {
  kind: string;
}

const MIN_FENCE_CHARS = 120;
const MIN_FENCE_LINES = 4;
const MIN_STACK_LINES = 6;

function isStackOrLogLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return (
    /^at\s+\S+.*:\d+/.test(trimmed) ||
    /^\s*File\s+".+",\s+line\s+\d+/.test(trimmed) ||
    /^Traceback \(most recent call last\):/.test(trimmed) ||
    /^goroutine\s+\d+/.test(trimmed) ||
    /^(?:panic|fatal|ERROR|WARN|INFO|Exception|Caused by):/i.test(trimmed) ||
    /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}/.test(trimmed)
  );
}

/**
 * Extracts large fenced code blocks and raw multi-line stack traces into short
 * placeholder tokens so the LLM reads them as reference context without
 * wasting output tokens re-emitting them verbatim.
 */
export function extractProtectedBlocks(rawPrompt: string): ShieldedPrompt {
  const blocks: ProtectedBlock[] = [];

  const registerBlock = (content: string, label: string): string => {
    const index = blocks.length + 1;
    const token = `{{REF_BLOCK_${index}}}`;
    blocks.push({ token, label, content });
    return token;
  };

  // 1. Extract large fenced code blocks (```...```)
  const fenceRegex = /```([a-zA-Z0-9_+-]*)\n[\s\S]*?\n```/g;
  const afterFences = rawPrompt.replace(fenceRegex, (match, lang: string) => {
    const lineCount = match.split("\n").length;
    if (match.length < MIN_FENCE_CHARS && lineCount < MIN_FENCE_LINES) {
      return match;
    }
    const label = lang ? `代码块 (${lang}, ${lineCount} 行)` : `代码块 (${lineCount} 行)`;
    return registerBlock(match, label);
  });

  // 2. Extract raw multi-line stack traces / timestamped logs outside fenced blocks
  const lines = afterFences.split("\n");
  const rebuilt: string[] = [];
  let i = 0;

  while (i < lines.length) {
    if (isStackOrLogLine(lines[i])) {
      let j = i;
      let logLineHits = 0;
      while (j < lines.length) {
        const line = lines[j];
        if (isStackOrLogLine(line)) {
          logLineHits++;
          j++;
        } else if (
          line.trim().length > 0 &&
          j + 1 < lines.length &&
          isStackOrLogLine(lines[j + 1])
        ) {
          j++;
        } else {
          break;
        }
      }
      const span = j - i;
      if (span >= MIN_STACK_LINES && logLineHits >= MIN_STACK_LINES - 1) {
        const chunk = lines.slice(i, j).join("\n");
        rebuilt.push(registerBlock(chunk, `日志/堆栈 (${span} 行)`));
        i = j;
        continue;
      }
    }
    rebuilt.push(lines[i]);
    i++;
  }

  return {
    maskedPrompt: rebuilt.join("\n"),
    blocks,
  };
}

/**
 * Restores all extracted blocks deterministically. If the model accidentally
 * omitted a placeholder token, appends the original block so zero code or logs
 * can ever be lost.
 */
export function restoreProtectedBlocks(
  optimizedPrompt: string,
  blocks: readonly ProtectedBlock[],
): { text: string; appendedFallbackCount: number } {
  if (blocks.length === 0) {
    return { text: optimizedPrompt, appendedFallbackCount: 0 };
  }

  let result = optimizedPrompt;
  const missing: ProtectedBlock[] = [];

  for (const block of blocks) {
    if (result.includes(block.token)) {
      result = result.split(block.token).join(block.content);
    } else {
      missing.push(block);
    }
  }

  if (missing.length > 0) {
    const appendix = missing.map((block) => block.content).join("\n\n");
    result = `${result.trimEnd()}\n\n${appendix}`;
  }

  return { text: result, appendedFallbackCount: missing.length };
}

const SECRET_RULES: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  {
    kind: "PEM 私钥",
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/,
  },
  {
    kind: "GitHub Personal Access Token",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  },
  {
    kind: "AWS Access Key ID",
    pattern: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    kind: "API Secret Key (sk-...)",
    pattern: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/,
  },
  {
    kind: "Bearer Token",
    pattern: /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._-]{24,}\b/i,
  },
];

/**
 * Lightweight outbound credential guard. Returns detected secret categories
 * without echoing secret values.
 */
export function detectSuspectedSecrets(text: string): SecretMatch[] {
  const hits: SecretMatch[] = [];
  for (const rule of SECRET_RULES) {
    if (rule.pattern.test(text)) {
      hits.push({ kind: rule.kind });
    }
  }
  return hits;
}
