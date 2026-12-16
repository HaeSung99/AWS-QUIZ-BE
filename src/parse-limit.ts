import { BadRequestException } from '@nestjs/common';

export function parseLimit(
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new BadRequestException('limit은 1 이상의 정수여야 합니다.');
  }
  const value = Number(raw.trim());
  if (value < 1) {
    throw new BadRequestException('limit은 1 이상의 정수여야 합니다.');
  }
  return Math.min(value, max);
}
