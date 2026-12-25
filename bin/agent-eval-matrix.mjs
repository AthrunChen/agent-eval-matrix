#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_BASE_URL, formatCsv, formatMarkdown, runEvalMatrix } from '../src/runner.mjs';
import { createSampleSuite, startMockEvalGateway } from '../src/mockGateway.mjs';

const VERSION = '1.0.0';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function printHelp() {
  console.log(`agent-eval-matrix v${VERSION}
Multi-model LLM evaluation harness comparing accuracy, JSON-schema compliance, tool calling, latency, and USD cost.

USAGE
  agent-eval-matrix demo [--format md|json|csv]
  agent-eval-matrix scaffold [suite.json]
  agent-eval-matrix run <suite.json> --models m1,m2,... [options]

OPTIONS
  --base-url <url>          OpenAI-compatible base URL (default: ${DEFAULT_BASE_URL})
  --api-key <key>           Bearer key (default: AINESTRA_API_KEY or OPENAI_API_KEY)
  --models <csv>            Comma-separated model IDs to compare
  --concurrency <n>         Parallel evaluation workers (default: 4)
  --min-pass-rate <pct>     Exit code 2 if top model pass rate is below this % (0-100)
  --format <fmt>            md (default), json, or csv
`);
}

function emit(report, format, minPassRate) {
  if (format === 'json') {
    console.log(JSON.stringify(report, null, 2));
  } else if (format === 'csv') {
    console.log(formatCsv(report));
  } else {
    console.log(formatMarkdown(report));
  }
  const topPass = report.leaderboard[0]?.passRatePct ?? 0;
  if (minPassRate !== null && topPass < minPassRate) {
    process.exit(2);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || 'help';
  const format = args.format === 'json' ? 'json' : args.format === 'csv' ? 'csv' : 'md';
  const minPassRate = args['min-pass-rate'] !== undefined ? Number(args['min-pass-rate']) : null;

  if (args.version || cmd === '--version' || cmd === '-v') {
    console.log(VERSION);
    return;
  }
  if (cmd === 'help' || args.help || cmd === '--help') {
    printHelp();
    return;
  }

  if (cmd === 'scaffold') {
    const outPath = path.resolve(args._[1] || 'eval-suite.json');
    fs.writeFileSync(outPath, JSON.stringify(createSampleSuite(), null, 2) + '\n', 'utf8');
    console.log(`Wrote starter evaluation suite to ${outPath}`);
    return;
  }

  if (cmd === 'demo') {
    const mock = await startMockEvalGateway();
    try {
      const report = await runEvalMatrix({
        suite: createSampleSuite(),
        models: ['claude-sonnet-5-6', 'gpt-6.3-astra', 'gemini-4-carbon', 'deepseek-v4.1-flash', 'weak-budget-model'],
        baseUrl: mock.baseUrl,
        apiKey: mock.validKey,
        concurrency: 4
      });
      emit(report, format, minPassRate);
    } finally {
      await mock.close();
    }
    return;
  }

  if (cmd === 'run') {
    const suitePath = args._[1];
    if (!suitePath || !fs.existsSync(suitePath)) {
      throw new Error('Provide an existing suite JSON path (or run `agent-eval-matrix scaffold` first).');
    }
    const suite = JSON.parse(fs.readFileSync(suitePath, 'utf8'));
    const models = String(args.models || 'claude-sonnet-5-6,gpt-6.3-astra,gemini-4-carbon,deepseek-v4.1-flash')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);

    const report = await runEvalMatrix({
      suite,
      models,
      baseUrl: args['base-url'] || process.env.AINESTRA_BASE_URL || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL,
      apiKey: args['api-key'] || process.env.AINESTRA_API_KEY || process.env.OPENAI_API_KEY || '',
      concurrency: Number(args.concurrency || 4)
    });
    emit(report, format, minPassRate);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
