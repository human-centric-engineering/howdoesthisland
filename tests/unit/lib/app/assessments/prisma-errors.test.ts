/**
 * Tests: the Prisma errors the app reads by code.
 *
 * @see lib/app/assessments/prisma-errors.ts
 */
import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { isForeignKeyFailure, isUniqueFailure } from '@/lib/app/assessments/prisma-errors';

const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('failed', { code, clientVersion: 'test' });

describe('isForeignKeyFailure', () => {
  it('is P2003 and nothing else', () => {
    expect(isForeignKeyFailure(known('P2003'))).toBe(true);
    expect(isForeignKeyFailure(known('P2002'))).toBe(false);
  });
});

describe('isUniqueFailure', () => {
  it('is P2002 and nothing else', () => {
    expect(isUniqueFailure(known('P2002'))).toBe(true);
    expect(isUniqueFailure(known('P2003'))).toBe(false);
  });

  it.each([null, undefined, 'P2002', new Error('P2002'), { message: 'P2002' }])(
    'is not %s',
    (err) => {
      expect(isUniqueFailure(err)).toBe(false);
    }
  );
});
