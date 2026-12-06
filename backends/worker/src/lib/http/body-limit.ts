import type { MiddlewareHandler } from 'hono';
import { BodyTooLarge, MAX_INGEST_BYTES, readBoundedBody } from './binary';

export const boundedRequestBody: MiddlewareHandler = async (c, next) => {
  if (c.req.raw.body) {
    if (Number(c.req.header('content-length')) > MAX_INGEST_BYTES) {
      await c.req.raw.body.cancel();
      return c.json({ error: 'too_large' }, 413);
    }
    try {
      const bytes = await readBoundedBody(c.req.raw.body, MAX_INGEST_BYTES);
      c.req.raw = new Request(c.req.raw, { body: bytes });
    } catch (error) {
      if (error instanceof BodyTooLarge) return c.json({ error: 'too_large' }, 413);
      throw error;
    }
  }
  await next();
};
