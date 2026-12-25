/**
 * Public reference USD rates per 1M input/output tokens for cost-vs-accuracy matrix scoring.
 */
export const MODEL_RATES = {
  'claude-opus-5-6': { input: 5.0, output: 25.0 },
  'claude-sonnet-5-6': { input: 3.0, output: 15.0 },
  'claude-opus-4-8': { input: 5.0, output: 25.0 },
  'claude-fable-5': { input: 3.0, output: 15.0 },
  'gpt-6.3-astra': { input: 2.5, output: 10.0 },
  'gpt-6.2-sol': { input: 2.0, output: 8.0 },
  'gpt-6.2-astra': { input: 1.5, output: 6.0 },
  'gpt-5.6-sol': { input: 2.0, output: 8.0 },
  'gpt-5.6-terra': { input: 1.25, output: 5.0 },
  'gpt-5.6-luna': { input: 0.5, output: 2.0 },
  'gemini-4-carbon': { input: 1.25, output: 10.0 },
  'gemini-4-argon': { input: 0.75, output: 4.5 },
  'gemini-3.8-flash': { input: 0.3, output: 2.5 },
  'kimi-k3': { input: 0.6, output: 2.0 },
  'kimi-k2.7-code': { input: 0.5, output: 1.8 },
  'glm-5.3-flash': { input: 0.4, output: 1.2 },
  'glm-5.2': { input: 0.5, output: 1.5 },
  'qwen-3.8-max': { input: 0.8, output: 3.2 },
  'minimax-m3': { input: 0.45, output: 1.6 },
  'deepseek-v4-pro': { input: 0.28, output: 0.42 },
  'deepseek-v4.1-flash': { input: 0.2, output: 0.35 },
  default: { input: 1.5, output: 6.0 }
};

export function resolveRate(modelId, overrides = {}) {
  const key = String(modelId || '').toLowerCase().trim();
  const merged = { ...MODEL_RATES, ...overrides };
  if (merged[key]) return merged[key];
  for (const [name, rate] of Object.entries(merged)) {
    if (name !== 'default' && key.includes(name.toLowerCase())) return rate;
  }
  return merged.default;
}

export function computeUsd(modelId, promptTokens, completionTokens, overrides = {}) {
  const rate = resolveRate(modelId, overrides);
  const usd =
    (Math.max(0, Number(promptTokens || 0)) * rate.input +
      Math.max(0, Number(completionTokens || 0)) * rate.output) /
    1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/**
 * Extract JSON payload from either raw JSON or a ```json fenced code block.
 */
export function extractJsonValue(text) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, error: 'empty response' };
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch (err) {
    return { ok: false, error: `invalid JSON: ${err.message}` };
  }
}

/**
 * Deterministic multi-assertion grader for text, regex, JSON schema, tool calls, and latency.
 */
export function gradeCaseResult(evalCase, response) {
  const expect = evalCase.expect || {};
  const failures = [];
  const content = String(response.content || '');
  const toolCalls = Array.isArray(response.toolCalls) ? response.toolCalls : [];

  if (response.error) {
    return { passed: false, score: 0, failures: [`request error: ${response.error}`] };
  }

  if (Array.isArray(expect.contains)) {
    for (const needle of expect.contains) {
      if (!content.toLowerCase().includes(String(needle).toLowerCase())) {
        failures.push(`missing expected text "${needle}"`);
      }
    }
  }

  if (Array.isArray(expect.notContains)) {
    for (const forbidden of expect.notContains) {
      if (content.toLowerCase().includes(String(forbidden).toLowerCase())) {
        failures.push(`contained forbidden text "${forbidden}"`);
      }
    }
  }

  if (expect.regex) {
    const re = new RegExp(expect.regex, expect.regexFlags || 'i');
    if (!re.test(content)) {
      failures.push(`did not match regex /${expect.regex}/`);
    }
  }

  if (expect.jsonSchema) {
    const parsed = extractJsonValue(content);
    if (!parsed.ok) {
      failures.push(parsed.error);
    } else if (typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) {
      failures.push('expected JSON object root');
    } else {
      const schema = expect.jsonSchema;
      for (const reqField of schema.required || []) {
        if (!(reqField in parsed.value)) {
          failures.push(`missing required JSON field "${reqField}"`);
        }
      }
      for (const [field, propDef] of Object.entries(schema.properties || {})) {
        if (!(field in parsed.value)) continue;
        const val = parsed.value[field];
        if (propDef.type === 'number' && typeof val !== 'number') {
          failures.push(`field "${field}" expected number, got ${typeof val}`);
        } else if (propDef.type === 'string' && typeof val !== 'string') {
          failures.push(`field "${field}" expected string, got ${typeof val}`);
        } else if (propDef.type === 'boolean' && typeof val !== 'boolean') {
          failures.push(`field "${field}" expected boolean, got ${typeof val}`);
        } else if (propDef.type === 'array' && !Array.isArray(val)) {
          failures.push(`field "${field}" expected array`);
        }
        if (Array.isArray(propDef.enum) && !propDef.enum.includes(val)) {
          failures.push(`field "${field}" value ${JSON.stringify(val)} not in enum`);
        }
      }
    }
  }

  if (expect.toolCall) {
    const targetName = expect.toolCall.name;
    const match = toolCalls.find((tc) => tc.name === targetName);
    if (!match) {
      failures.push(`expected tool_call "${targetName}", got [${toolCalls.map((t) => t.name).join(', ')}]`);
    } else if (expect.toolCall.requiredArgs) {
      let argsObj = {};
      try {
        argsObj = typeof match.arguments === 'string' ? JSON.parse(match.arguments) : match.arguments || {};
      } catch {
        failures.push(`tool_call "${targetName}" returned invalid JSON arguments`);
      }
      for (const key of expect.toolCall.requiredArgs) {
        if (!(key in argsObj)) {
          failures.push(`tool_call "${targetName}" missing required arg "${key}"`);
        }
      }
    }
  }

  if (expect.maxLatencyMs && response.latencyMs > Number(expect.maxLatencyMs)) {
    failures.push(`latency ${response.latencyMs}ms exceeded maxLatencyMs ${expect.maxLatencyMs}ms`);
  }

  return {
    passed: failures.length === 0,
    score: failures.length === 0 ? 1 : 0,
    failures
  };
}
