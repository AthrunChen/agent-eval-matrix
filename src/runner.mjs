import { performance } from 'node:perf_hooks';
import { computeUsd, gradeCaseResult } from './grader.mjs';

export const DEFAULT_BASE_URL = 'https://api.ainestracloud.com/v1';

function normalizeBaseUrl(raw) {
  const clean = String(raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  return clean.endsWith('/v1') ? clean : `${clean}/v1`;
}

function redact(msg, apiKey) {
  let text = String(msg || '');
  if (apiKey && apiKey.length >= 6) {
    text = text.split(apiKey).join('[REDACTED]');
  }
  return text;
}

async function runSingleCall({ baseUrl, apiKey, model, evalCase, fetchImpl }) {
  const started = performance.now();
  try {
    const body = {
      model,
      temperature: evalCase.temperature ?? 0,
      max_tokens: evalCase.maxTokens ?? 256,
      messages: evalCase.messages || [{ role: 'user', content: evalCase.prompt || '' }]
    };
    if (Array.isArray(evalCase.tools) && evalCase.tools.length > 0) {
      body.tools = evalCase.tools;
      body.tool_choice = evalCase.toolChoice || 'auto';
    }

    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });

    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        latencyMs,
        statusCode: res.status,
        promptTokens: 0,
        completionTokens: 0,
        content: '',
        toolCalls: [],
        error: redact(`HTTP ${res.status}: ${errText.slice(0, 160)}`, apiKey)
      };
    }

    const json = await res.json();
    const msg = json?.choices?.[0]?.message || {};
    const toolCalls = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.map((tc) => ({
          name: tc?.function?.name || '',
          arguments: tc?.function?.arguments || '{}'
        }))
      : [];

    return {
      latencyMs,
      statusCode: res.status,
      promptTokens: Number(json?.usage?.prompt_tokens || 0),
      completionTokens: Number(json?.usage?.completion_tokens || 0),
      content: typeof msg.content === 'string' ? msg.content : '',
      toolCalls,
      error: null
    };
  } catch (err) {
    return {
      latencyMs: Math.round(performance.now() - started),
      statusCode: 0,
      promptTokens: 0,
      completionTokens: 0,
      content: '',
      toolCalls: [],
      error: redact(err instanceof Error ? err.message : String(err), apiKey)
    };
  }
}

/**
 * Execute an eval suite across multiple models and produce a ranked cost/accuracy/latency matrix.
 */
export async function runEvalMatrix({
  suite,
  models,
  baseUrl = DEFAULT_BASE_URL,
  apiKey,
  concurrency = 4,
  customRates = {},
  fetchImpl = globalThis.fetch
}) {
  if (!apiKey) {
    throw new Error('Missing API key: pass --api-key or set AINESTRA_API_KEY (get key: https://ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=agent-eval-matrix) / OPENAI_API_KEY.');
  }
  const cases = Array.isArray(suite?.cases) ? suite.cases : [];
  if (cases.length === 0) {
    throw new Error('Evaluation suite must contain at least one case in suite.cases.');
  }
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const taskList = [];
  for (const model of models) {
    for (const evalCase of cases) {
      taskList.push({ model, evalCase });
    }
  }

  const rawResults = new Array(taskList.length);
  let cursor = 0;

  async function worker() {
    while (cursor < taskList.length) {
      const idx = cursor++;
      const { model, evalCase } = taskList[idx];
      const resp = await runSingleCall({ baseUrl: normalizedBase, apiKey, model, evalCase, fetchImpl });
      const grade = gradeCaseResult(evalCase, resp);
      const costUsd = computeUsd(model, resp.promptTokens, resp.completionTokens, customRates);
      rawResults[idx] = {
        model,
        caseId: evalCase.id,
        category: evalCase.category || 'general',
        passed: grade.passed,
        failures: grade.failures,
        latencyMs: resp.latencyMs,
        promptTokens: resp.promptTokens,
        completionTokens: resp.completionTokens,
        costUsd
      };
    }
  }

  const workerCount = Math.max(1, Math.min(Number(concurrency || 4), taskList.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const leaderboard = models.map((model) => {
    const rows = rawResults.filter((r) => r.model === model);
    const passed = rows.filter((r) => r.passed).length;
    const total = rows.length;
    const passRatePct = total > 0 ? Math.round((passed / total) * 10000) / 100 : 0;
    const avgLatencyMs =
      total > 0 ? Math.round(rows.reduce((sum, r) => sum + r.latencyMs, 0) / total) : 0;
    const totalCostUsd =
      Math.round(rows.reduce((sum, r) => sum + r.costUsd, 0) * 1_000_000) / 1_000_000;
    const totalTokens = rows.reduce((sum, r) => sum + r.promptTokens + r.completionTokens, 0);

    return {
      model,
      passed,
      total,
      passRatePct,
      avgLatencyMs,
      totalTokens,
      totalCostUsd,
      failedCases: rows.filter((r) => !r.passed).map((r) => ({ id: r.caseId, failures: r.failures }))
    };
  });

  // Sort by passRate desc, then totalCost asc, then latency asc
  leaderboard.sort((a, b) => {
    if (b.passRatePct !== a.passRatePct) return b.passRatePct - a.passRatePct;
    if (a.totalCostUsd !== b.totalCostUsd) return a.totalCostUsd - b.totalCostUsd;
    return a.avgLatencyMs - b.avgLatencyMs;
  });

  const bestAccuracy = leaderboard[0] || null;
  const perfectModels = leaderboard.filter((m) => m.passRatePct === 100);
  const bestValuePool = perfectModels.length > 0 ? perfectModels : leaderboard;
  const cheapestTop = [...bestValuePool].sort((a, b) => a.totalCostUsd - b.totalCostUsd)[0] || null;
  const fastestTop = [...bestValuePool].sort((a, b) => a.avgLatencyMs - b.avgLatencyMs)[0] || null;
  const priciestModel = [...leaderboard].sort((a, b) => b.totalCostUsd - a.totalCostUsd)[0] || null;

  const savingsVsPriciestPct =
    cheapestTop && priciestModel && priciestModel.totalCostUsd > 0
      ? Math.round(((priciestModel.totalCostUsd - cheapestTop.totalCostUsd) / priciestModel.totalCostUsd) * 10000) / 100
      : 0;

  return {
    suiteName: suite.name || 'Unnamed Eval Suite',
    endpoint: normalizedBase,
    evaluatedAt: new Date().toISOString(),
    caseCount: cases.length,
    modelCount: models.length,
    recommendations: {
      highestAccuracyModel: bestAccuracy?.model || null,
      bestValueModel: cheapestTop?.model || null,
      fastestTopModel: fastestTop?.model || null,
      costSavingsVsMostExpensivePct: savingsVsPriciestPct
    },
    leaderboard,
    results: rawResults
  };
}

export function formatMarkdown(report) {
  const lines = [
    `# Agent Eval Matrix — ${report.suiteName}`,
    '',
    `- **Endpoint**: \`${report.endpoint}\``,
    `- **Matrix size**: ${report.modelCount} model(s) × ${report.caseCount} case(s)`,
    `- **Best value recommendation**: \`${report.recommendations.bestValueModel}\` (saves **${report.recommendations.costSavingsVsMostExpensivePct}%** vs highest-cost model at matching top pass rate)`,
    `- **Fastest top model**: \`${report.recommendations.fastestTopModel}\``,
    '',
    '| Rank | Model | Pass Rate | Passed | Avg Latency | Tokens | Suite USD |',
    '| :---: | --- | ---: | :---: | ---: | ---: | ---: |'
  ];

  report.leaderboard.forEach((row, i) => {
    lines.push(
      `| ${i + 1} | \`${row.model}\` | **${row.passRatePct.toFixed(1)}%** | ${row.passed}/${row.total} | ${row.avgLatencyMs}ms | ${row.totalTokens} | $${row.totalCostUsd.toFixed(6)} |`
    );
  });

  const anyFailures = report.leaderboard.some((r) => r.failedCases.length > 0);
  if (anyFailures) {
    lines.push('', '## Failed Cases', '');
    for (const row of report.leaderboard) {
      for (const fc of row.failedCases) {
        lines.push(`- \`${row.model}\` / \`${fc.id}\`: ${fc.failures.join('; ')}`);
      }
    }
  }

  return lines.join('\n');
}

export function formatCsv(report) {
  const header = 'model,passed,total,pass_rate_pct,avg_latency_ms,total_tokens,total_cost_usd';
  const rows = report.leaderboard.map(
    (r) => `${r.model},${r.passed},${r.total},${r.passRatePct},${r.avgLatencyMs},${r.totalTokens},${r.totalCostUsd}`
  );
  return [header, ...rows].join('\n');
}
