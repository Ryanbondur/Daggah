import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  GET as authGet,
  OPTIONS as authOptions,
  POST as authPost,
} from '../../api/_lib/authApi';
import { GET as clanBoardGet, OPTIONS as clanBoardOptions } from '../../api/_lib/clanBoardApi';
import {
  GET as clanGet,
  OPTIONS as clanOptions,
  POST as clanPost,
} from '../../api/_lib/clanApi';
import { OPTIONS as matchOptions, POST as matchPost } from '../../api/_lib/matchApi';
import { OPTIONS as raidDuelOptions, POST as raidDuelPost } from '../../api/_lib/raidDuelApi';
import { GET, OPTIONS, POST, PUT } from '../../api/_lib/saveApi';
import { GET as seasonGet, OPTIONS as seasonOptions } from '../../api/_lib/seasonApi';
import { GET as pingGet } from '../../api/ping';

/** Convert a Node IncomingMessage into a web Request for local Vite / start adapters. */
export async function nodeToWebRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? '127.0.0.1';
  const url = new URL(req.url ?? '/', `http://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    headers.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  if (!hasBody) {
    return new Request(url, { method, headers });
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return new Request(url, {
    method,
    headers,
    body: Buffer.concat(chunks),
  });
}

export async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
}

/** Route /api/daggah-save, /api/daggah-auth, /api/daggah-clan, /api/daggah-clan-board through web handlers. */
export async function handleDaggahSaveApi(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<boolean> {
  const path = (req.url ?? '/').split('?')[0];

  const pingRoutes: Record<string, () => Promise<Response>> = {
    '/api/ping': pingGet,
  };
  const pingHandler = pingRoutes[path ?? ''];
  if (pingHandler) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      await writeWebResponse(res, await pingHandler());
      return true;
    }
    await writeWebResponse(
      res,
      Response.json(
        { error: 'method_not_allowed' },
        { status: 405, headers: { allow: 'GET', 'cache-control': 'private, no-store' } },
      ),
    );
    return true;
  }

  if (path === '/api/daggah-auth') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'GET':
        response = await authGet(request);
        break;
      case 'POST':
        response = await authPost(request);
        break;
      case 'OPTIONS':
        response = await authOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'GET, POST, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path === '/api/daggah-season') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'GET':
      case 'HEAD':
        response = await seasonGet(request);
        break;
      case 'OPTIONS':
        response = await seasonOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'GET, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    if (req.method === 'HEAD') {
      response = new Response(null, { status: response.status, headers: response.headers });
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path === '/api/daggah-clan-board') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'GET':
      case 'HEAD':
        response = await clanBoardGet(request);
        break;
      case 'OPTIONS':
        response = await clanBoardOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'GET, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path === '/api/daggah-clan') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'GET':
        response = await clanGet(request);
        break;
      case 'POST':
        response = await clanPost(request);
        break;
      case 'OPTIONS':
        response = await clanOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'GET, POST, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path === '/api/daggah-raid-duel') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'POST':
        response = await raidDuelPost(request);
        break;
      case 'OPTIONS':
        response = await raidDuelOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'POST, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path === '/api/daggah-match') {
    const request = await nodeToWebRequest(req);
    let response: Response;
    switch (req.method) {
      case 'POST':
        response = await matchPost(request);
        break;
      case 'OPTIONS':
        response = await matchOptions();
        break;
      default:
        response = Response.json(
          { error: 'method_not_allowed' },
          {
            status: 405,
            headers: { allow: 'POST, OPTIONS', 'cache-control': 'private, no-store' },
          },
        );
    }
    await writeWebResponse(res, response);
    return true;
  }

  if (path !== '/api/daggah-save') return false;

  const request = await nodeToWebRequest(req);
  let response: Response;
  switch (req.method) {
    case 'GET':
      response = await GET(request);
      break;
    case 'PUT':
      response = await PUT(request);
      break;
    case 'POST':
      response = await POST(request);
      break;
    case 'OPTIONS':
      response = await OPTIONS();
      break;
    default:
      response = Response.json(
        { error: 'method_not_allowed' },
        {
          status: 405,
          headers: { allow: 'GET, PUT, POST, OPTIONS', 'cache-control': 'private, no-store' },
        },
      );
  }
  await writeWebResponse(res, response);
  return true;
}
