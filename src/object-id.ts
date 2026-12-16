import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

/** 24자리 hex가 아니면 500(CastError) 대신 404 */
export function parseObjectId(
  id: string,
  notFoundMessage: string,
): Types.ObjectId {
  const normalized = id.trim().toLowerCase();
  if (!/^[a-f0-9]{24}$/.test(normalized)) {
    throw new NotFoundException(notFoundMessage);
  }
  return new Types.ObjectId(normalized);
}
