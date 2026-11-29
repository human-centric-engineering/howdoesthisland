/**
 * Tests: the report item keys (t-115). Every id a shipped framework gives an
 * appeal, a group or a dimension must fit the item grammar, or its "Doesn't
 * land with me" control could only name the section.
 *
 * @see lib/app/feedback/wire.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportItemKey } from '@/lib/app/feedback/wire';

const DATA = join(process.cwd(), 'lib/app/frameworks/howdoesthisland/data');
const withIds = z.array(z.looseObject({ id: z.string() })).optional();
const model = z.looseObject({
  appeals: withIds,
  groups: withIds,
  dimensions: withIds,
  extra_dimensions: withIds,
  lenses: withIds,
});

const versions = readdirSync(DATA).filter((f) => /^model-.*\.json$/.test(f));

describe('reportItemKey', () => {
  it('keeps a key that fits the grammar, and gives none for one that does not', () => {
    expect(reportItemKey('dim-aud_hook')).toBe('dim-aud_hook');
    expect(reportItemKey('ethos')).toBe('ethos');
    expect(reportItemKey('dim-Eth.Competence')).toBeUndefined();
    expect(reportItemKey('x'.repeat(65))).toBeUndefined();
  });

  it('finds the shipped framework versions', () => {
    expect(versions.length).toBeGreaterThan(0);
  });

  it.each(versions)('fits every appeal, group and dimension id in %s', (file) => {
    const m = model.parse(JSON.parse(readFileSync(join(DATA, file), 'utf8')));
    const groupIds = [...(m.appeals ?? []), ...(m.groups ?? [])].map((x) => x.id);
    const dimIds = [
      ...(m.dimensions ?? []),
      ...(m.extra_dimensions ?? []),
      ...(m.lenses ?? []),
    ].map((x) => `dim-${x.id}`);
    expect(groupIds.length + dimIds.length).toBeGreaterThan(0);
    const misfits = [...groupIds, ...dimIds].filter((k) => reportItemKey(k) === undefined);
    expect(misfits).toEqual([]);
  });
});
