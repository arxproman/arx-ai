import { NextResponse } from 'next/server';
import { fromArxPage } from '@/lib/guard';
import { changeProvider, readConfig, setLocalOnly, testProvider, toPublic } from '@/lib/providers';

export const dynamic = 'force-dynamic';
const denied = () => NextResponse.json({ error: 'درخواست غیرمجاز است' }, { status: 403 });
const state = () => {
  const config = readConfig();
  return { localOnly: config.localOnly, token: config.token, providers: config.providers.map(toPublic) };
};

export async function GET(req: Request) {
  if (!fromArxPage(req)) return denied();
  try { return NextResponse.json(state()); } catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 500 }); }
}

export async function PATCH(req: Request) {
  if (!fromArxPage(req)) return denied();
  const body = await req.json().catch(() => null);
  try {
    if (typeof body?.localOnly === 'boolean') setLocalOnly(body.localOnly);
    else if (typeof body?.id === 'string') {
      const text = (v: unknown) => (typeof v === 'string' && v.length <= 2000 ? v : undefined);
      changeProvider({
        id: body.id, baseUrl: text(body.baseUrl), model: text(body.model), key: text(body.key),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        move: body.move === 1 || body.move === -1 ? body.move : undefined,
      });
    } else throw new Error('درخواست نامعتبر است');
    return NextResponse.json(state());
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}

/** Checks one provider and returns the models it offers. */
export async function POST(req: Request) {
  if (!fromArxPage(req)) return denied();
  const id = (await req.json().catch(() => null))?.id;
  if (typeof id !== 'string') return NextResponse.json({ error: 'درخواست نامعتبر است' }, { status: 400 });
  return NextResponse.json(await testProvider(id));
}
