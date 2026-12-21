import { hasToken } from '@/lib/guard';
import { chat, forward, readConfig, route, type ChatMessage } from '@/lib/providers';

export const dynamic = 'force-dynamic';
const fail = (status: number, message: string) => Response.json({ error: { message, type: 'arx_error' } }, { status });

/** OpenAI-compatible gateway: other local apps use every ARX provider through one address. */
export async function POST(req: Request) {
  if (!hasToken(req)) return fail(401, 'Invalid ARX token');
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.messages) || !body.messages.length) return fail(400, 'messages is required');
  const { response, attempts } = await forward(body, req.signal);
  if (response) return response;

  const first = route(readConfig(), body.model)[0];
  const plain = body.messages.every((m: ChatMessage) => typeof m.content === 'string' && ['system', 'user', 'assistant'].includes(m.role));
  if (first && plain && !body.tools && !body.stream) {
    const { answer } = await chat(body.messages, body.model, req.signal);
    if (answer) return Response.json({
      id: `arx-${Date.now()}`, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: `${answer.provider.id}/${answer.provider.model}`,
      choices: [{ index: 0, message: { role: 'assistant', content: answer.text }, finish_reason: 'stop' }],
    });
  }
  return fail(503, attempts.length ? attempts.map(a => `${a.provider}: ${a.error}`).join('; ') : 'No provider is enabled for this request');
}
