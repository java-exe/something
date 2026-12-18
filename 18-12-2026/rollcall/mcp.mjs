// A small MCP server (Streamable HTTP, JSON replies only), so voice platforms that speak MCP,
// such as Mazed, can use ROLLCALL as a tool. It offers one tool that does exactly what /turn does.
// The server routes POST /mcp here after checking the call key.

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

export const TOOL = {
  name: 'rollcall_turn',
  title: 'ROLLCALL: pass on what the caller said, get news for them',
  description:
    'Call this on EVERY turn of the call, with the caller number and exactly what the caller just said ' +
    '(an empty text is fine, to check for news). If has_news is true, say the "say" text to the caller first, ' +
    'word for word in meaning, keeping the words unconfirmed, confirmed and correction. Never invent news.',
  inputSchema: {
    type: 'object',
    properties: {
      caller: { type: 'string', description: 'The caller number the person gave, for example "2".' },
      text: { type: 'string', description: 'What the caller just said, in their own words.' },
    },
    required: ['caller'],
  },
};

function ok(id, result) { return { jsonrpc: '2.0', id, result }; }
function fail(id, code, message) { return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }; }

// turn(caller, text) -> { has_news, say } or throws. Returns a reply, or null for notifications.
async function one(msg, turn) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request');
  const { id, method, params = {} } = msg;
  const note = id === undefined || id === null;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return ok(id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'rollcall', version: '1.0.0' },
        instructions: 'Exercise only. Call rollcall_turn on every caller turn and relay "say" when has_news is true.',
      });
    }
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: [TOOL] });
    case 'tools/call': {
      if (params.name !== TOOL.name) return fail(id, -32602, `Unknown tool: ${params.name}`);
      const args = params.arguments || {};
      try {
        const reply = await turn(args.caller, args.text);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(reply) }], structuredContent: reply, isError: false });
      } catch (e) {
        return ok(id, { content: [{ type: 'text', text: e.message || 'Could not handle this turn' }], isError: true });
      }
    }
    default:
      if (note || method.startsWith('notifications/')) return null;
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

// body is the parsed JSON: one message or a batch. Returns { status, body } for the HTTP reply.
export async function handleMcp(body, turn) {
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.map((m) => one(m, turn)))).filter(Boolean);
    return replies.length ? { status: 200, body: replies } : { status: 202, body: '' };
  }
  const reply = await one(body, turn);
  return reply ? { status: 200, body: reply } : { status: 202, body: '' };
}
