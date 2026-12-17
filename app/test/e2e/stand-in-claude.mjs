/**
 * Stands in for Claude Code in the whole test: it speaks enough of the Agent SDK's protocol to take
 * a message and answer it, and "builds" by writing one small app. It uses no account.
 *
 * A message with "wait" in it is never answered, as a long build would be.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const session = randomUUID();
const say = (message) => process.stdout.write(`${JSON.stringify({ session_id: session, uuid: randomUUID(), ...message })}\n`);
let builds = 0;

// The test checks that none of these are left running.
appendFileSync(path.join(process.cwd(), 'stand-ins.txt'), `${process.pid}\n`);

for await (const line of readline.createInterface({ input: process.stdin })) {
  const message = JSON.parse(line);
  if (message.type === 'control_request') {
    say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: { commands: [], models: [], agents: [], account: {} } } });
  } else if (message.type === 'user') {
    const text = JSON.stringify(message.message.content);
    say({ type: 'system', subtype: 'init', cwd: process.cwd(), tools: [], mcp_servers: [], model: 'stand-in', permissionMode: 'default', slash_commands: [], apiKeySource: 'none', output_style: 'default', skills: [], plugins: [] });
    if (/\bwait\b/i.test(text)) continue;
    builds += 1;
    const label = text.includes('Build the prototype') ? 'First' : 'Second';
    writeFileSync(
      path.join(process.cwd(), 'prototype', 'src', 'App.tsx'),
      `import { useState } from 'react';\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return <button type="button" className="go" onClick={() => setCount(count + 1)}>${label} {count}</button>;\n}\n`,
    );
    say({ type: 'assistant', parent_tool_use_id: null, message: { id: 'm', type: 'message', role: 'assistant', model: 'stand-in', content: [{ type: 'text', text: `${label} version written.` }], stop_reason: 'end_turn', usage: {} } });
    say({ type: 'result', subtype: 'success', is_error: false, duration_ms: 1000, duration_api_ms: 0, num_turns: builds, result: 'done', total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [] });
  }
}
