import type { NextApiRequest, NextApiResponse } from 'next';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { catalog, desktopEnv, launch, localBlender } from '../../scripts/creative-runtime.mjs';
import { buildModel, triangleData, validPlan, type Plan } from '@/lib/creative-geometry';

export const config = { api: { bodyParser: {sizeLimit:'64kb'}, responseLimit:'16mb' } };
let exporting = false;
let lastLaunch = 0;
const formats = {
  zip: 'application/zip',
  glb: 'model/gltf-binary',
  blend: 'application/octet-stream',
};
type Format = keyof typeof formats;
const loopback = (address?: string) => ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address || '');

function local(req: NextApiRequest) {
  const { host, origin, forwarded } = req.headers;
  if (!loopback(req.socket.remoteAddress) || !host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return false;
  if (forwarded || req.headers['x-arx-tools'] !== '1') return false;
  for (const header of ['x-forwarded-for','x-real-ip']) {
    const value = req.headers[header];
    if (value && String(value).split(',').some(address => !loopback(address.trim()))) return false;
  }
  if (req.headers['x-forwarded-host'] && req.headers['x-forwarded-host'] !== host) return false;
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return false;
  if (req.method === 'POST' && (!origin || !req.headers['content-type']?.startsWith('application/json'))) return false;
  return !origin || origin === 'http://' + host || origin === 'https://' + host;
}

async function exportFile(plan: Plan, format: Format) {
  const blender = localBlender();
  if (!blender) throw new Error('blender');
  const folder = await mkdtemp(join(tmpdir(), 'arx-scene-'));
  try {
    const model = buildModel(plan);
    const meshes = triangleData(model);
    model.forEach(({ geometry, material }) => { geometry.dispose(); material.dispose(); });
    const data = JSON.stringify({format, meshes});
    if (Buffer.byteLength(data) > 8 * 1024 * 1024) throw new Error('size');
    await writeFile(join(folder, 'scene.json'), data, { mode: 0o600, flag:'wx' });
    const script = join(process.cwd(), 'scripts', 'arx-blender.py');
    await promisify(execFile)(blender, [
      '--background','--factory-startup','--disable-autoexec','--threads','2','--python-exit-code','1',
      '--python', script, '--', folder,
    ], {
      cwd:folder, timeout:60_000, killSignal:'SIGKILL', shell:false, maxBuffer:512*1024,
      env:{NODE_ENV:process.env.NODE_ENV,...desktopEnv(), HOME:folder, TMPDIR:folder, XDG_CONFIG_HOME:folder, XDG_CACHE_HOME:folder},
    });
    const file = await readFile(join(folder, 'ARX.' + format));
    if (file.length < 20 || file.length > 16*1024*1024) throw new Error('size');
    return file;
  } finally { await rm(folder, {recursive:true, force:true}); }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!local(req)) return res.status(403).json({error:'local'});
  if (req.method === 'GET') return res.json({tools:catalog(), blender:Boolean(localBlender())});
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).end(); }
  const { action, id, plan, format } = req.body ?? {};
  if (action === 'launch' && typeof id === 'string') {
    if (Date.now() - lastLaunch < 1250) return res.status(429).json({error:'busy'});
    lastLaunch = Date.now();
    try { return res.json({result:await launch(id)}); }
    catch (error) {
      const code = error instanceof Error ? error.message : 'launch';
      return res.status(code === 'unknown' ? 400 : 503)
        .json({error:['unknown','missing','desktop','snap'].includes(code) ? code : 'launch'});
    }
  }
  if (action !== 'export' || typeof format !== 'string' || !Object.hasOwn(formats,format) || !validPlan(plan)) {
    return res.status(400).json({error:'sheet'});
  }
  if (exporting) return res.status(429).json({error:'busy'});
  exporting = true;
  try {
    const file = await exportFile(plan,format as Format);
    res.setHeader('Content-Type',formats[format as Format]);
    res.setHeader('Content-Disposition','attachment; filename="ARX.' + format + '"');
    return res.status(200).send(file);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    return res.status(422).json({error:['overlap','size','sheet'].includes(reason) ? reason : 'blender'});
  } finally { exporting = false; }
}
