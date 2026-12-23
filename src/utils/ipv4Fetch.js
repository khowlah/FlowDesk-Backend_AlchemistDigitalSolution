import http from 'node:http';
import https from 'node:https';

const httpAgent = new http.Agent({ keepAlive: true, family: 4 });
const httpsAgent = new https.Agent({ keepAlive: true, family: 4 });

function normalizeHeaders(rawHeaders) {
  const result = {};
  const headers = new Headers(rawHeaders || {});
  headers.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}

async function serializeBody(body) {
  if (body === undefined || body === null) {
    return null;
  }
  if (typeof body === 'string' || Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(body);
  }
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  }
  if (typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  return String(body);
}

/**
 * IPv4-only Fetch API adapter backed by Node's native http/https agents.
 * Prevents undici IPv6 Happy Eyeballs stalls in container environments such as Render.
 * @param {string|URL|Request} input
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export async function ipv4Fetch(input, init = {}) {
  const isRequest = typeof Request !== 'undefined' && input instanceof Request;
  const targetUrl = new URL(isRequest ? input.url : String(input));
  const method = (init.method || (isRequest ? input.method : 'GET')).toUpperCase();
  const headers = normalizeHeaders(init.headers || (isRequest ? input.headers : undefined));
  const signal = init.signal || (isRequest ? input.signal : undefined);

  const rawBody =
    init.body !== undefined
      ? init.body
      : isRequest && method !== 'GET' && method !== 'HEAD'
        ? await input.arrayBuffer()
        : null;
  const bodyBuffer = await serializeBody(rawBody);

  const isHttps = targetUrl.protocol === 'https:';
  const transport = isHttps ? https : http;
  const agent = isHttps ? httpsAgent : httpAgent;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      targetUrl,
      {
        method,
        headers,
        agent
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const responseHeaders = new Headers();
          for (const [key, val] of Object.entries(res.headers)) {
            if (Array.isArray(val)) {
              for (const item of val) {
                responseHeaders.append(key, item);
              }
            } else if (val !== undefined) {
              responseHeaders.set(key, val);
            }
          }

          const statusCode = res.statusCode || 500;
          const emptyBodyStatus =
            statusCode === 204 || statusCode === 205 || statusCode === 304 || method === 'HEAD';

          resolve(
            new Response(emptyBodyStatus ? null : buf, {
              status: statusCode,
              statusText: res.statusMessage || '',
              headers: responseHeaders
            })
          );
        });
      }
    );

    req.on('error', reject);

    if (signal) {
      if (signal.aborted) {
        req.destroy(new DOMException('The operation was aborted', 'AbortError'));
        return;
      }
      const onAbort = () => {
        req.destroy(new DOMException('The operation was aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => signal.removeEventListener('abort', onAbort));
    }

    if (bodyBuffer !== null) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}
