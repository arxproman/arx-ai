import { timingSafeEqual } from 'node:crypto';
import { readConfig } from '@/lib/providers';

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** True for the ARX page itself. The Host check stops DNS rebinding. */
export function fromArxPage(req: Request): boolean {
  const host = req.headers.get('host') ?? '';
  if (!LOCAL_HOST.test(host)) return false;
  const origin = req.headers.get('origin');
  if (origin) return origin === `http://${host}`;
  return req.headers.get('sec-fetch-site') === 'same-origin';
}

/** True for a local program that knows the token saved in the ARX data folder. */
export function hasToken(req: Request): boolean {
  if (!LOCAL_HOST.test(req.headers.get('host') ?? '')) return false;
  const given = Buffer.from((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''));
  const expected = Buffer.from(readConfig().token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
