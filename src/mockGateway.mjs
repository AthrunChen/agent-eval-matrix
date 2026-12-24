import http from 'node:http';

export function createSampleSuite() {
  return {
    name: 'Coding Agent Core Capabilities Suite',
    cases: [
      {
        id: 'json-incident-triage',
        category: 'structured-output',
        prompt: 'Classify HTTP 502 upstream timeout into JSON with keys severity (P0|P1|P2), retryable (boolean), and summary (string).',
        expect: {
          jsonSchema: {
            required: ['severity', 'retryable', 'summary'],
            properties: {
              severity: { type: 'string', enum: ['P0', 'P1', 'P2'] },
              retryable: { type: 'boolean' },
              summary: { type: 'string' }
            }
          }
        }
      },
      {
        id: 'sql-safety-check',
        category: 'code-review',
        prompt: 'Spot the security vulnerability in `SELECT * FROM users WHERE email = \'' + '${input}' + '\'` and name the mitigation.',
        expect: {
          contains: ['injection', 'parameter'],
          notContains: ['safe as written']
        }
      },
      {
        id: 'tool-call-pricing',
        category: 'tool-calling',
        prompt: 'Look up public pricing for model deepseek-v4-pro using the lookup_model_price tool.',
        tools: [
          {
            type: 'function',
            function: {
              name: 'lookup_model_price',
              description: 'Return per-1M token pricing for a model ID.',
              parameters: {
                type: 'object',
                properties: { model_id: { type: 'string' } },
                required: ['model_id']
              }
            }
          }
        ],
        expect: {
          toolCall: {
            name: 'lookup_model_price',
            requiredArgs: ['model_id']
          }
        }
      }
    ]
  };
}

/**
 * Ephemeral local multi-model mock gateway simulating realistic speed/accuracy/cost trade-offs.
 */
export async function startMockEvalGateway(validKey = 'eval-demo-token') {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${validKey}`) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unauthorized' } }));
        return;
      }
      if (req.url !== '/v1/chat/completions' || req.method !== 'POST') {
        res.writeHead(404);
        res.end();
        return;
      }

      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const model = String(body.model || 'unknown');
      const userPrompt = String(body.messages?.[body.messages.length - 1]?.content || '');

      let message = { role: 'assistant', content: 'OK' };
      if (Array.isArray(body.tools) && body.tools.length > 0) {
        message = {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_eval_1',
              type: 'function',
              function: { name: 'lookup_model_price', arguments: '{"model_id":"deepseek-v4-pro"}' }
            }
          ]
        };
      } else if (userPrompt.includes('Classify HTTP 502')) {
        if (model === 'weak-budget-model') {
          message = { role: 'assistant', content: 'Severity is probably high.' };
        } else {
          message = {
            role: 'assistant',
            content: '{"severity":"P1","retryable":true,"summary":"Upstream gateway timeout"}'
          };
        }
      } else if (userPrompt.includes('SELECT * FROM users')) {
        message = {
          role: 'assistant',
          content: 'This query is vulnerable to SQL injection. Use parameterized queries / prepared statements.'
        };
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'eval-mock-1',
          object: 'chat.completion',
          model,
          choices: [{ index: 0, message, finish_reason: 'stop' }],
          usage: { prompt_tokens: 420, completion_tokens: 95, total_tokens: 515 }
        })
      );
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    validKey,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
}
