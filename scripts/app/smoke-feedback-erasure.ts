/**
 * Smoke: a writer's feedback outlives their erasure, scrubbed, and their
 * workspace's, against the real database (t-114). Free: no AI call is made.
 *
 *   npx tsx --env-file=.env.local scripts/app/smoke-feedback-erasure.ts
 *
 * (No npm script: `package.json` is Sunrise's, and a line there would be a
 * divergence carried for one smoke run.)
 *
 * What the unit tests cannot show, because they fake the transaction: that
 * the hand-written FKs really SET NULL (a `Restrict` would refuse the
 * erasure; a `Cascade` would delete the report), that core's `eraseUser()`
 * runs the app's scrub hook inside its transaction before the user row goes,
 * and that the restricted app role can write and read the table. Under
 * `TENANCY_MODE=multi`.
 *
 * In a fresh workspace, two fresh writers each send a report naming the
 * first. The first is erased; then the workspace. Self-cleaning: the reports
 * are deleted and the second writer erased in `finally`.
 *
 * Exit 0 passed, 1 a check failed.
 */
import { createFeedback } from '@/lib/app/feedback/reports';
import { REMOVED } from '@/lib/app/feedback/erasure';
import { createWorkspaceOrg } from '@/lib/app/workspaces/provision';
import { prisma } from '@/lib/db/client';
import { eraseOrg } from '@/lib/privacy/erase-org';
import { requestUserErasure } from '@/lib/privacy/erasure-requests';
import { isMultiTenant, runAsOrg, runAsSystem } from '@/lib/tenancy/context';

let failures = 0;

function check(ok: boolean, what: string): void {
  console.log(`  ${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failures++;
}

const system = <T>(fn: () => Promise<T>) => runAsSystem('smoke: feedback erasure', fn);

async function main(): Promise<number> {
  check(isMultiTenant(), 'TENANCY_MODE is multi');
  if (failures > 0) return 1;

  const stamp = Date.now();
  const org = await system(() =>
    createWorkspaceOrg('Smoke feedback erasure', `smoke-feedback-${stamp}`)
  );
  const email = `smoke-feedback-${stamp}@example.test`;
  const [erased, other] = await system(() =>
    Promise.all([
      prisma.user.create({ data: { name: 'Petra Smokewell', email } }),
      prisma.user.create({
        data: { name: 'Owen Other', email: `smoke-feedback-${stamp}-2@example.test` },
      }),
    ])
  );
  const reportIds: string[] = [];
  let orgErased = false;
  let erasedDone = false;
  let otherErased = false;
  try {
    const asOrg = <T>(fn: () => Promise<T>) => runAsOrg(org.id, fn);
    const mine = await asOrg(() =>
      createFeedback(erased.id, {
        kind: 'request',
        message: `Petra Smokewell here (${email}). Smokewell wants slide decks reviewed.`,
      })
    );
    const theirs = await asOrg(() =>
      createFeedback(other.id, {
        kind: 'praise',
        message: 'Petra Smokewell showed me this. Great.',
      })
    );
    reportIds.push(mine.id, theirs.id);

    await requestUserErasure({ userId: erased.id, actorUserId: erased.id, reason: 'self_service' });
    erasedDone = true;

    await system(async () => {
      const kept = await prisma.feedbackReport.findUnique({ where: { id: mine.id } });
      check(kept !== null, 'the erased writer’s report is kept');
      check(kept?.userId === null, 'with no link to them');
      check(
        kept !== null && !/Petra|Smokewell|smoke-feedback/.test(kept.message),
        `and their name and email address scrubbed from it ("${kept?.message ?? ''}")`
      );
      check(
        kept?.message.includes(REMOVED) === true && kept.message.includes('slide decks'),
        'the rest of what they wrote stays'
      );
      check(kept?.workspaceId === org.id, 'it still names the workspace it came from');

      const untouched = await prisma.feedbackReport.findUnique({ where: { id: theirs.id } });
      check(
        untouched?.message === 'Petra Smokewell showed me this. Great.' &&
          untouched.userId === other.id,
        'another writer’s report, though it names them, is untouched'
      );
    });

    await system(() => eraseOrg({ orgId: org.id, actor: { kind: 'system', name: 'smoke' } }));
    orgErased = true;
    await system(async () => {
      const rows = await prisma.feedbackReport.findMany({ where: { id: { in: reportIds } } });
      check(rows.length === 2, 'both reports outlive the workspace');
      check(
        rows.every((r) => r.workspaceId === null),
        'with the workspace link cleared'
      );
    });
  } finally {
    await system(async () => {
      await prisma.feedbackReport.deleteMany({ where: { id: { in: reportIds } } });
      if (!orgErased) await eraseOrg({ orgId: org.id, actor: { kind: 'system', name: 'smoke' } });
    }).catch((err: unknown) => {
      console.error('  ✗ could not clean up the smoke reports or workspace:', err);
      failures++;
    });
    // Each writer erased whatever happened, so a failed run leaves no one behind.
    if (!erasedDone) {
      await requestUserErasure({
        userId: erased.id,
        actorUserId: erased.id,
        reason: 'self_service',
      }).catch((err: unknown) => {
        console.error(`  ✗ could not erase the smoke user ${erased.id}:`, err);
        failures++;
      });
    }
    if (!otherErased) {
      await requestUserErasure({ userId: other.id, actorUserId: other.id, reason: 'self_service' })
        .then(() => {
          otherErased = true;
        })
        .catch((err: unknown) => {
          console.error(`  ✗ could not erase the smoke user ${other.id}:`, err);
          failures++;
        });
    }
  }
  return failures > 0 ? 1 : 0;
}

main()
  .then(async (code) => {
    console.log(code === 0 ? 'Feedback erasure smoke passed.' : `${failures} check(s) failed.`);
    await prisma.$disconnect();
    process.exit(code);
  })
  .catch(async (err: unknown) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
