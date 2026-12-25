import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJsonValue, gradeCaseResult } from '../src/grader.mjs';
import { formatCsv, formatMarkdown, runEvalMatrix } from '../src/runner.mjs';
import { createSampleSuite, startMockEvalGateway } from '../src/mockGateway.mjs';

test('extractJsonValue handles raw JSON and fenced markdown JSON blocks', () => {
  assert.deepEqual(extractJsonValue('{"ok":true}').value, { ok: true });
  assert.deepEqual(extractJsonValue('Here you go:\n```json\n{"severity":"P1"}\n```').value, { severity: 'P1' });
  assert.equal(extractJsonValue('not json').ok, false);
});

test('gradeCaseResult validates contains, jsonSchema, toolCall, and latency gates', () => {
  const res = gradeCaseResult(
    {
      id: 'c1',
      expect: {
        jsonSchema: {
          required: ['severity', 'retryable'],
          properties: { severity: { type: 'string', enum: ['P0', 'P1'] }, retryable: { type: 'boolean' } }
        },
        maxLatencyMs: 100
      }
    },
    { content: '{"severity":"P1","retryable":true}', toolCalls: [], latencyMs: 42, error: null }
  );
  assert.equal(res.passed, true);

  const bad = gradeCaseResult(
    { id: 'c2', expect: { maxLatencyMs: 20, contains: ['parameterized'] } },
    { content: 'Looks fine', toolCalls: [], latencyMs: 55, error: null }
  );
  assert.equal(bad.passed, false);
  assert.equal(bad.failures.length, 2);
});

test('runEvalMatrix ranks models by pass rate then cost, recommends best value, and never leaks secrets', async () => {
  const sentinelToken = 'eval-secret-token-never-print-777';
  const mock = await startMockEvalGateway(sentinelToken);
  try {
    const report = await runEvalMatrix({
      suite: createSampleSuite(),
      models: ['claude-sonnet-5-6', 'gpt-6.3-astra', 'gemini-4-carbon', 'deepseek-v4.1-flash', 'weak-budget-model'],
      baseUrl: mock.baseUrl,
      apiKey: sentinelToken,
      concurrency: 4
    });

    assert.equal(report.caseCount, 3);
    assert.equal(report.modelCount, 5);
    assert.equal(report.recommendations.bestValueModel, 'deepseek-v4.1-flash');
    assert.ok(report.recommendations.costSavingsVsMostExpensivePct > 90);

    const weak = report.leaderboard.find((r) => r.model === 'weak-budget-model');
    assert.equal(weak.passed, 2);
    assert.equal(weak.failedCases[0].id, 'json-incident-triage');

    const md = formatMarkdown(report);
    const csv = formatCsv(report);
    const json = JSON.stringify(report);
    assert.ok(md.includes('Agent Eval Matrix'));
    assert.ok(csv.startsWith('model,passed,total,pass_rate_pct'));
    assert.ok(!md.includes(sentinelToken));
    assert.ok(!csv.includes(sentinelToken));
    assert.ok(!json.includes(sentinelToken));
  } finally {
    await mock.close();
  }
});
