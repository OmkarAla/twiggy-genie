import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { getDb } from '../db/client';
import { getUserByBearerToken } from '../auth/users';
import { registerTools } from './tools';

function unauthorized(): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: { code: 'UNAUTHORIZED', message: 'Missing or invalid bearer token.' },
    }),
    {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' },
    },
  );
}

export async function handleMcpRequest(req: Request): Promise<Response> {
  const auth = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) return unauthorized();

  const db = getDb();
  const user = await getUserByBearerToken(db, match[1].trim());
  if (!user) return unauthorized();

  const server = new McpServer({ name: 'twiggy-genie', version: '1.0.0' });
  registerTools(server, { db, user });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
