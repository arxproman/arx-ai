#!/usr/bin/env node
// ARX Studio — one local MCP session per requested Craft app.
import { spawn } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { once } from 'node:events';

const [flag, path, ...extra] = process.argv.slice(2);
if (flag !== '--workspace' || !path || !isAbsolute(path) || extra.length) {
  console.error('Usage: node arx-studio-mcp.mjs --workspace /absolute/directory');
  process.exit(2);
}
const workspace = realpathSync(path);
if (!statSync(workspace).isDirectory()) throw new Error('Workspace must be a directory');
const roots = ['--automation-read-root', workspace, '--automation-write-root', workspace];
const apps = new Map([
  ['anicraft', ['Animation', 'mcp', ...roots]],
  ['photocraft', ['Raster images', 'mcp', '--headless', ...roots]],
  ['designcraft', ['Page layout', 'mcp', ...roots]],
  ['texturecraft', ['3D textures', 'mcp', ...roots]],
  ['vectorcraft', ['Vector graphics', '--safe-mode', 'mcp', ...roots]],
  ['figcraft', ['Interfaces', 'mcp', '--headless', ...roots]],
  ['soundcraft', ['Audio', 'mcp', ...roots]],
  ['solidcraft', ['CAD', 'mcp', '--headless', '--require-allow-path', '--allow-path', workspace, '--all-tools']],
  ['effectcraft', ['Motion graphics', 'mcp', ...roots]],
  ['pdfcraft', ['PDF', 'mcp', ...roots]],
  ['deckcraft', ['Presentations', 'mcp', ...roots]],
  ['materialcraft', ['Procedural materials', 'mcp', ...roots]],
]);
const cli = name => '/usr/bin/' + name + '-cli';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const info = { name: 'arx-studio', version: '1.0.0' };
const mib = 1024 * 1024;
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const app = { type: 'string', enum: [...apps.keys()] };
const tools = [
  { name: 'studio_apps', description: 'List supported local Craft apps, executable availability and the shared workspace. Starts no apps.',
    inputSchema: schema({}), annotations: { readOnlyHint: true } },
  { name: 'studio_tools', description: 'Discover tools with original input schemas from one headless Craft app. Optional case-insensitive search by name or description. Repeat with nextOffset while present.',
    inputSchema: schema({ app, search: { type: 'string', maxLength: 256 }, offset: {type: 'integer', minimum: 0}, limit: {type: 'integer', minimum: 1, maximum: 25} }, ['app']),
    annotations: { readOnlyHint: true } },
  { name: 'studio_call', description: 'Invoke one listed tool with its original arguments in a persistent headless Craft session. Tools can edit workspace files. Save work before disconnecting.',
    inputSchema: schema({ app, tool: { type: 'string', minLength: 1 }, arguments: { type: 'object', additionalProperties: true } }, ['app', 'tool']) },
];

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const envelope = fields => JSON.stringify({ jsonrpc: '2.0', ...fields }) + '\n';
const error = (code, message) => ({code, message: String(message).slice(0, 1200)});
const resultText = value => ({content:[{type:'text', text: JSON.stringify(value)}]});
const failure = message => ({isError:true, content:[{type:'text', text:String(message).slice(0, 1600)}]});
const sessions = new Map();

// Bound bytes before parsing, including lines arriving across many chunks.
async function* lines(stream, ceiling) {
  let parts = [], size = 0;
  for await (const chunk of stream) {
    let from = 0;
    while (from < chunk.length) {
      const end = chunk.indexOf(10, from);
      const part = chunk.subarray(from, end < 0 ? chunk.length : end);
      size += part.length;
      if (size > ceiling) throw new Error('MCP message exceeds ' + (ceiling / mib) + ' MiB');
      parts.push(part);
      if (end < 0) break;
      if (size) yield Buffer.concat(parts, size).toString('utf8');
      size = 0;
      parts = [];
      from = end + 1;
    }
  }
  if (size) yield Buffer.concat(parts, size).toString('utf8');
}

class Session {
  seq = 0;
  closed = false;
  constructor(name) {
    this.name = name;
    const [, ...args] = apps.get(name);
    this.child = spawn(cli(name), args, {
      cwd: workspace, shell: false, stdio: ['pipe','pipe','pipe'],
      // Do not inherit app bridge flags, plugin paths, control tokens or API keys.
      env: {PATH:'/usr/bin:/bin', LANG:'C.UTF-8', HOME:process.env.HOME},
    });
    this.child.stderr.resume();
    this.child.once('error', e => this.close(e.message));
    this.child.stdin.on('error', e => this.close(e.message));
    this.child.once('close', (code, signal) => this.close('Process exited (' + (signal || code) + ')'));
    this.read().catch(e => this.close(e.message));
  }

  async read() {
    for await (const line of lines(this.child.stdout, 16 * mib)) {
      const msg = JSON.parse(line);
      if (msg.method === 'notifications/tools/list_changed') this.catalog = undefined;
      if (msg.method && msg.id != null) {
        const response = msg.method === 'ping' ? {result:{}} : {error:error(-32601,'Unsupported server request')};
        this.child.stdin.write(envelope({id:msg.id, ...response}));
        continue;
      }
      if (!this.pending || msg.id !== this.pending.id) continue;
      const {resolve, reject, timer} = this.pending;
      clearTimeout(timer);
      this.pending = undefined;
      if (msg.error) reject(new Error(msg.error.message || 'Craft RPC error'));
      else if (object(msg.result)) resolve(msg.result);
      else reject(new Error('Invalid Craft RPC result'));
    }
    this.close('Craft closed its output');
  }

  request(method, params) {
    if (this.closed || this.pending) throw new Error('Craft session unavailable');
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close('Timed out during ' + method + '. Verify files before retrying.'), method === 'tools/call' ? 120000 : 30000);
      this.pending = {id, resolve, reject, timer};
      this.child.stdin.write(envelope({id, method, params}));
    });
  }

  async init() {
    const reply = await this.request('initialize', {protocolVersion:versions[0], clientInfo:info, capabilities:{}});
    if (!versions.includes(reply.protocolVersion) || !reply.capabilities?.tools) throw new Error('Unsupported MCP version or missing tools capability');
    this.child.stdin.write(envelope({ method:'notifications/initialized' }));
  }

  async list() {
    if (this.catalog) return this.catalog;
    const all = [];
    let cursor, size = 0;
    for (let i = 0; i < 128; i++) {
      const page = await this.request('tools/list', cursor ? {cursor} : {});
      if (!Array.isArray(page.tools)) throw new Error('Invalid tools/list reply');
      size += Buffer.byteLength(JSON.stringify(page.tools));
      if (size > 16 * mib) throw new Error('Craft catalog exceeds 16 MiB');
      for (const tool of page.tools) {
        if (typeof tool?.name !== 'string' || !object(tool.inputSchema)) throw new Error('Invalid native tool schema');
        all.push(tool);
      }
      if (!page.nextCursor) return this.catalog = all;
      cursor = page.nextCursor;
    }
    throw new Error('Too many tool pages');
  }

  close(reason) {
    if (this.closed) return;
    this.closed = true;
    sessions.delete(this.name);
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error(reason));
      this.pending = undefined;
    }
    this.child.stdin.end();
    const term = setTimeout(() => this.child.kill('SIGTERM'), 500);
    const kill = setTimeout(() => this.child.kill('SIGKILL'), 2000);
    term.unref(); kill.unref();
    this.child.once('close', () => { clearTimeout(term); clearTimeout(kill); });
  }
}

async function invoke(name, args) {
  if (name === 'studio_apps') {
    return resultText({workspace, apps:[...apps].map(([id, [purpose]]) => {
      let installed = true;
      try { accessSync(cli(id), constants.X_OK); } catch { installed = false; }
      return {id, purpose, installed, running:sessions.has(id)};
    })});
  }
  const {app, search = '', offset = 0, limit = 8} = args;
  if (!apps.has(app)) throw new Error('Use an app listed in studio_apps');
  if (name === 'studio_tools') {
    if (typeof search !== 'string' || search.length > 256 || !Number.isSafeInteger(offset) || offset < 0 ||
        !Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error('Invalid search, offset or limit');
  } else if (typeof args.tool !== 'string' || !args.tool || !object(args.arguments ?? {})) {
    throw new Error('Expected a tool name and an arguments object');
  }

  let session = sessions.get(app);
  if (!session) {
    session = new Session(app);
    sessions.set(app, session);
    try { await session.init(); }
    catch (e) { session.close(e.message); throw e; }
  }
  const catalog = await session.list();
  if (name === 'studio_call') {
    if (!catalog.some(t => t.name === args.tool)) throw new Error('Tool unavailable. Check studio_tools for this app.');
    const result = await session.request('tools/call', {name:args.tool, arguments:args.arguments ?? {}});
    if (!Array.isArray(result.content)) throw new Error('Invalid native tool reply');
    if (Buffer.byteLength(JSON.stringify(result)) > 8 * mib)
      return failure('Tool completed with a result over 8 MiB. Inspect saved files before retrying. Request a smaller preview or export to the workspace.');
    return result;
  }
  const term = search.trim().toLowerCase();
  const matches = catalog.filter(t => !term || [t.name, t.title, t.description].some(s => typeof s === 'string' && s.toLowerCase().includes(term)));
  const items = [];
  let bytes = 0;
  for (const tool of matches.slice(offset, offset + limit)) {
    bytes += Buffer.byteLength(JSON.stringify(tool));
    if (bytes > 256 * 1024 && items.length) break;
    if (bytes > 8 * mib) throw new Error('Individual tool schema exceeds 8 MiB');
    items.push(tool);
  }
  const next = offset + items.length;
  return resultText({app, tools:items, total:matches.length, nextOffset:next < matches.length ? next : null});
}

let state = 'new';
async function dispatch(msg) {
  if (!object(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' ||
      (msg.id !== undefined && !['string','number'].includes(typeof msg.id))) return {id:null,error:error(-32600,'Invalid request')};
  const {method, id, params} = msg;
  if (id === undefined) {
    if (method === 'notifications/initialized' && state === 'negotiating') state = 'ready';
    return;
  }
  if (method === 'ping') return {id, result:{}};
  if (method === 'initialize' && state === 'new') {
    if (typeof params?.protocolVersion !== 'string') return {id,error:error(-32602,'Expected protocolVersion')};
    state = 'negotiating';
    return {id,result:{protocolVersion:versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities:{tools:{}}, serverInfo:info}};
  }
  if (state !== 'ready') return {id,error:error(-32002,'Client has not initialized')};
  if (method === 'tools/list') return {id,result:{tools}};
  if (method !== 'tools/call') return {id,error:error(-32601,'Method not found')};
  const tool = tools.find(t => t.name === params?.name);
  const args = params?.arguments ?? {};
  if (!tool || !object(args) || Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties,key)))
    return {id,error:error(-32602,'Unknown tool or invalid arguments')};
  try { return {id,result:await invoke(tool.name, args)}; }
  catch (e) { return {id,result:failure((apps.has(args.app) ? args.app + ': ' : '') + e.message)}; }
}

function shutdown() {
  for (const session of sessions.values()) session.close('Studio disconnected');
  process.stdin.destroy();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
process.stdout.once('error', shutdown);
try {
  // Serialize requests so edits in each persistent document retain their order.
  for await (const line of lines(process.stdin, 4 * mib)) {
    if (!line.trim()) continue;
    let reply;
    try { reply = await dispatch(JSON.parse(line)); }
    catch (e) { reply = {id:null,error:error(-32700,'Invalid JSON')}; }
    if (reply && !process.stdout.write(envelope(reply))) await once(process.stdout, 'drain');
  }
} catch (e) {
  console.error('ARX Studio:', e.message);
  process.exitCode = 1;
} finally {
  shutdown();
}

