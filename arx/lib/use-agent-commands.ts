'use client';

import { useEffect, useRef } from 'react';
import type { AgentCommand } from '@/lib/agent-commands';

/** Runs commands that agents send through the ARX MCP server. */
export function useAgentCommands(run: (command: AgentCommand) => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const source = new EventSource('/api/agent');
    source.onmessage = event => latest.current(JSON.parse(event.data) as AgentCommand);
    return () => source.close();
  }, []);
}
