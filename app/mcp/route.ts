import { handleMcpRequest } from '@/lib/mcp/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: { code: 'METHOD_NOT_ALLOWED', message: 'This MCP endpoint is stateless: use POST with a bearer token.' },
    }),
    { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST' } },
  );
}

export async function POST(req: Request): Promise<Response> {
  return handleMcpRequest(req);
}

export async function GET(_req: Request): Promise<Response> {
  return methodNotAllowed();
}

export async function DELETE(_req: Request): Promise<Response> {
  return methodNotAllowed();
}
