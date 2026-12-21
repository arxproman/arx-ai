#!/usr/bin/env node
// ARX MCP server (stdio). Lets any MCP host open and control a running ARX.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const base = process.env.ARX_URL || 'http://127.0.0.1:38773';
const dataDir = process.env.ARX_DATA_DIR || path.join(homedir(), '.arx');

const regions = [
  'back:adductors-left', 'back:adductors-right', 'back:ankles-left', 'back:ankles-right', 'back:calves-left',
  'back:calves-right', 'back:deltoids-left', 'back:deltoids-right', 'back:feet-left', 'back:feet-right',
  'back:forearm-left', 'back:forearm-right', 'back:gluteal-left', 'back:gluteal-right', 'back:hamstring-left',
  'back:hamstring-right', 'back:hands-left', 'back:hands-right', 'back:head', 'back:lower-back-left',
  'back:lower-back-right', 'back:neck', 'back:trapezius-left', 'back:trapezius-right', 'back:triceps-left',
  'back:triceps-right', 'back:upper-back-left', 'back:upper-back-right', 'front:abs-left', 'front:abs-right',
  'front:adductors-left', 'front:adductors-right', 'front:ankles-left', 'front:ankles-right', 'front:biceps-left',
  'front:biceps-right', 'front:calves-left', 'front:calves-right', 'front:chest-left', 'front:chest-right',
  'front:deltoids-left', 'front:deltoids-right', 'front:feet-left', 'front:feet-right', 'front:forearm-left',
  'front:forearm-right', 'front:hands-left', 'front:hands-right', 'front:head', 'front:knees-left',
  'front:knees-right', 'front:neck', 'front:obliques-left', 'front:obliques-right', 'front:quadriceps-left',
  'front:quadriceps-right', 'front:tibialis-left', 'front:tibialis-right', 'front:trapezius-left', 'front:trapezius-right',
  'front:triceps-left', 'front:triceps-right',
];
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const choice = (...values) => ({ type: 'string', enum: values });

const tools = [
  { name: 'arx_status', description: 'Check whether ARX is running and which local services answer.', inputSchema: object({}), annotations: { readOnlyHint: true } },
  { name: 'arx_open', description: 'Open one ARX module in the ARX window.', inputSchema: object({ module: choice('anatomy', 'globe', 'board', 'camera', 'engineering', 'science', 'mindlab') }, ['module']) },
  {
    name: 'arx_anatomy',
    description: 'Show the 3D anatomy and select a region, focus an organ, or change the view. Left and right are the body\'s own sides.',
    inputSchema: object({
      region: choice(...regions),
      organ: choice('brain', 'heart', 'lungs', 'stomach', 'liver', 'kidneys'),
      variant: choice('glass', 'clinical', 'vascular', 'neural'),
      side: choice('front', 'back'),
      layers: object(Object.fromEntries(['skin', 'muscles', 'skeleton', 'organs', 'nerves', 'vessels'].map(k => [k, { type: 'boolean' }]))),
      reset: { type: 'boolean' },
    }),
  },
  { name: 'arx_shape', description: 'Draw a shape on the ARX 3D board.', inputSchema: object({ shape: choice('line', 'circle', 'square', 'cube', 'sphere') }, ['shape']) },
  { name: 'arx_ask', description: 'Ask the models connected in ARX settings. Uses the saved order and falls back to the next one.', inputSchema: object({ prompt: { type: 'string', minLength: 1, maxLength: 20000 }, model: { type: 'string', description: 'Optional provider/model id' } }, ['prompt']) },
];

function token() {
  try { return JSON.parse(readFileSync(path.join(dataDir, 'providers.json'), 'utf8')).token; }
  catch { throw new Error('ARX has no local token yet. Start ARX and open Settings once.'); }
}

async function request(route, body, timeout = 10_000) {
  let res;
  try {
    res = await fetch(base + route, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(timeout),
      headers: body ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` } : {}, body: body && JSON.stringify(body),
    });
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') throw new Error(`ARX is not running at ${base}`);
    throw error;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message ?? data.error ?? `ARX answered HTTP ${res.status}`);
  return data;
}

async function command(body) {
  const { windows } = await request('/api/agent', body);
  return windows ? `Done in ${windows} ARX window(s).` : `0 windows: ARX is running but no page is open. Open ${base}`;
}

const run = {
  arx_status: async () => JSON.stringify(await request('/api/status')),
  arx_open: ({ module }) => command({ type: 'open', module }),
  arx_anatomy: args => command({ type: 'anatomy', command: args }),
  arx_shape: ({ shape }) => command({ type: 'shape', shape }),
  arx_ask: async ({ prompt, model }) => {
    const data = await request('/api/v1/chat/completions', { model: model ?? 'arx-auto', messages: [{ role: 'user', content: prompt }] }, 180_000);
    return data.choices?.[0]?.message?.content || 'The model returned no text.';
  },
};

async function answer({ method, params }) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'arx', version: '0.1.0' } };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools };
  if (method === 'tools/call') {
    if (!Object.hasOwn(run, params?.name)) throw Object.assign(new Error('Unknown tool'), { code: -32602 });
    try { return { content: [{ type: 'text', text: await run[params.name](params.arguments ?? {}) }] }; }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  }
  throw Object.assign(new Error('Method not found'), { code: -32601 });
}

const reply = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
createInterface({ input: process.stdin }).on('line', async line => {
  let message;
  try { message = JSON.parse(line); } catch { return reply({ id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (message.id === undefined) return;
  try { reply({ id: message.id, result: await answer(message) }); }
  catch (error) { reply({ id: message.id, error: { code: error.code ?? -32603, message: error.message } }); }
});
