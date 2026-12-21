import { fromArxPage, hasToken } from '@/lib/guard';
import { checkAgentCommand, listen, send } from '@/lib/agent-commands';

export const dynamic = 'force-dynamic';

/** The ARX page listens here for commands. */
export async function GET(req: Request) {
  if (!fromArxPage(req)) return new Response(null, { status: 403 });
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const write = (text: string) => { try { controller.enqueue(encoder.encode(text)); } catch { stop(); } };
      const off = listen(command => write(`data: ${JSON.stringify(command)}\n\n`));
      const beat = setInterval(() => write(': beat\n\n'), 20_000);
      stop = () => { off(); clearInterval(beat); };
      req.signal.addEventListener('abort', stop);
      write(': ready\n\n');
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  if (!hasToken(req)) return Response.json({ error: 'Invalid ARX token' }, { status: 401 });
  const command = checkAgentCommand(await req.json().catch(() => null));
  if (!command) return Response.json({ error: 'Unknown command' }, { status: 400 });
  return Response.json({ windows: send(command) });
}
