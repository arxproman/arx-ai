import { hasToken } from '@/lib/guard';
import { readConfig, route } from '@/lib/providers';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!hasToken(req)) return Response.json({ error: { message: 'Invalid ARX token' } }, { status: 401 });
  const data = route(readConfig()).map(p => ({ id: `${p.id}/${p.model}`, object: 'model', owned_by: p.id }));
  return Response.json({ object: 'list', data: [{ id: 'arx-auto', object: 'model', owned_by: 'arx' }, ...data] });
}
