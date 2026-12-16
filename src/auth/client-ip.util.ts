import { Request } from 'express';

/** nginx가 덮어쓴 X-Real-IP. 없으면 소켓 주소. X-Forwarded-For는 쓰지 않는다. */
export function extractClientIp(req: Request): string {
  const header = req.headers['x-real-ip'];
  const realIp = Array.isArray(header) ? header[0] : header;
  if (typeof realIp === 'string' && realIp.trim().length > 0) {
    return realIp.trim().slice(0, 128);
  }
  const raw = req.socket?.remoteAddress ?? '';
  return raw.replace(/^::ffff:/, '').slice(0, 128) || '0.0.0.0';
}
