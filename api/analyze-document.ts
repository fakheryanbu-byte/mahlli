import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAnalyzeDocumentRequest } from '../server/apiHandlers.ts';

type VercelRequest = IncomingMessage & {
  body?: unknown;
};

const MAX_BODY_BYTES = 25 * 1024 * 1024;

class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload too large');
  }
}

async function readJsonBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
        throw new PayloadTooLargeError();
      }
      try {
        return JSON.parse(req.body);
      } catch {
        return null;
      }
    }
    return req.body;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError();
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export default async function handler(req: VercelRequest, res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }));
    return;
  }

  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      res.statusCode = 413;
      res.end(JSON.stringify({ code: 'PAYLOAD_TOO_LARGE', message: 'Request payload is too large.' }));
      return;
    }
    res.statusCode = 400;
    res.end(JSON.stringify({ code: 'INVALID_REQUEST', message: 'Invalid request body.' }));
    return;
  }

  const outcome = await handleAnalyzeDocumentRequest(getClientIp(req), body);

  res.statusCode = outcome.status;
  res.end(JSON.stringify(outcome.body));
}
