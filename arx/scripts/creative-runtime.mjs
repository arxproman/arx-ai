import { constants, accessSync } from 'node:fs';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

// Only these static Linux executable paths may be used, with no user arguments.
const native = (id, name, category, purpose, cli = true) => ({
  id, name, category, purpose, paths: ['/usr/bin/' + id], cli: cli ? '/usr/bin/' + id + '-cli' : null,
});
const snap = (id, name, category, purpose, cli = false) => ({
  id, name, category, purpose, paths: ['/snap/bin/' + id], cli: cli ? '/snap/bin/' + id + '.cli' : null,
});
const blenderPaths = ['/usr/bin/blender', '/snap/blender/current/blender', '/snap/bin/blender'];
const registry = [
  { ...native('blender', 'Blender', 'model', 'مدل‌سازی و رندر', false), paths: blenderPaths },
  snap('o3de.editor', 'O3DE Editor', 'model', 'موتور بازی و صحنه'),
  native('solidcraft', 'SolidCraft', 'model', 'طراحی پارامتریک سه‌بعدی'),
  snap('cadcraft', 'CADCraft', 'model', 'نقشه‌های دوبعدی و DXF', true),
  snap('librepcb', 'LibrePCB', 'model', 'مدار و برد چاپی'),
  native('materialcraft', 'MaterialCraft', 'model', 'ساخت متریال با گره‌ها'),
  native('texturecraft', 'TextureCraft', 'model', 'بافت مدل سه‌بعدی'),
  native('anicraft', 'AniCraft', 'media', 'پویانمایی دوبعدی'),
  native('filmcraft', 'FilmCraft', 'media', 'تدوین فیلم'),
  native('effectcraft', 'EffectCraft', 'media', 'جلوه‌های بصری'),
  { ...native('soundcraft', 'SoundCraft', 'media', 'ضبط و میکس صدا'), paths: ['/usr/bin/soundcraft', '/snap/bin/soundcraft'] },
  snap('obs-studio', 'OBS Studio', 'media', 'ضبط و پخش زنده'),
  native('photocraft', 'PhotoCraft', 'design', 'ویرایش لایه‌ای عکس'),
  native('lightcraft', 'LightCraft', 'design', 'پردازش عکس خام'),
  native('vectorcraft', 'VectorCraft', 'design', 'طراحی برداری و SVG'),
  native('figcraft', 'FigCraft', 'design', 'طراحی رابط و نمونهٔ اولیه'),
  native('designcraft', 'DesignCraft', 'design', 'صفحه‌آرایی و چاپ'),
  native('deckcraft', 'DeckCraft', 'docs', 'ارائه و اسلاید'),
  native('pdfcraft', 'PDFCraft', 'docs', 'ویرایش و ترکیب PDF'),
  snap('gridcraft', 'GridCraft', 'docs', 'جدول و محاسبات', true),
  snap('wordcraft', 'WordCraft', 'docs', 'نگارش اسناد', true),
  native('craft-anything', 'Craft Anything', 'suite', 'بررسی و ساخت نرم‌افزار'),
  native('artcraft-launcher', 'ArtCraft Launcher', 'suite', 'مدیریت مجموعهٔ Craft', false),
];
function executable(path) {
  if (!path || process.platform !== 'linux') return false;
  try { accessSync(path, constants.X_OK); return true; } catch { return false; }
}
export function localBlender() { return blenderPaths.find(executable); }
export function catalog() {
  const desktop = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  return registry.map(({id, name, purpose, category, paths, cli}) => {
    const file = paths.find(executable);
    return { id, name, purpose, category, installed: Boolean(file), desktop,
      snap: Boolean(file?.startsWith('/snap/bin/')), cli: executable(cli) };
  });
}
function lookup(id) {
  const entry = registry.find(item => item.id === id);
  if (!entry) throw new Error('unknown');
  return entry;
}
// Never forward app, provider, or router credentials to another process.
export function desktopEnv() {
  const env = { PATH: '/usr/local/bin:/usr/bin:/bin:/snap/bin' };
  const names = ['HOME','USER','LOGNAME','LANG','LANGUAGE','LC_ALL','DISPLAY','WAYLAND_DISPLAY','XAUTHORITY',
    'XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS','XDG_DATA_DIRS','XDG_CURRENT_DESKTOP','XDG_SESSION_TYPE','DESKTOP_SESSION'];
  for (const key of names) if (process.env[key]) env[key] = process.env[key];
  return env;
}
export async function launch(id) {
  const entry = lookup(id), file = entry.paths.find(executable);
  if (!file) throw new Error('missing');
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('desktop');
  return new Promise((resolve, reject) => {
    const child = spawn(file, [], { stdio: 'ignore', detached: true, shell: false,
      cwd: process.env.HOME || '/', env: desktopEnv() });
    const timer = setTimeout(() => { child.unref(); resolve('started'); }, 1250);
    child.once('error', () => { clearTimeout(timer); reject(new Error('launch')); });
    child.once('exit', code => {
      clearTimeout(timer);
      if (code === 0) resolve('sent');
      else reject(new Error(file.startsWith('/snap/bin/') ? 'snap' : 'launch'));
    });
  });
}
export async function help(id) {
  const file = lookup(id).cli;
  if (!executable(file)) throw new Error('missing');
  const result = await promisify(execFile)(file, ['--help'], { shell: false, timeout: 5000,
    maxBuffer: 128 * 1024, env: desktopEnv() });
  return result.stdout || result.stderr;
}
