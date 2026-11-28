-- t-109: the facts a writer confirms while being coached, with the reach they
-- choose (.context/app/coaching.md, "Saved facts").
--
-- Generated with `prisma migrate diff` from the previous schema to this one
-- (schema to schema, as 20261123100000_app_project_document was), and read:
-- no drops.
--
-- Added by hand:
-- - `app_coaching_fact_reach_project` CHECK: `projectId` is set exactly when
--   the reach is `PROJECT`. With `projectId` CASCADE and `originProjectId`
--   SET NULL, deleting a project deletes its project-reach facts and clears
--   the origin of the wider ones, with no trigger.
-- - `createdByUserId` → "user", SET NULL (B11): the fact is the workspace's
--   and outlives its saver's erasure. A Prisma relation would edit core's
--   schema.
-- Drift probes for both in lib/app/db-drift.ts.
--
-- The table is tenant-owned: it takes the `org_isolation` policy
-- (lib/tenancy/isolation.ts orgIsolationPolicySql(), verbatim), and the block
-- at the end follows the install's tenancy switch as
-- `20261114180010_app_assessments` does.

-- CreateEnum
CREATE TYPE "FactReach" AS ENUM ('PROJECT', 'PROJECTS', 'WORKSPACE');

-- CreateEnum
CREATE TYPE "FactSource" AS ENUM ('COACHING');

-- CreateTable
CREATE TABLE "app_coaching_fact" (
    "id" TEXT NOT NULL,
    "orgId" TEXT,
    "statement" TEXT NOT NULL,
    "reach" "FactReach" NOT NULL DEFAULT 'PROJECT',
    "projectId" TEXT,
    "originProjectId" TEXT,
    "source" "FactSource" NOT NULL,
    "sourceAssessmentId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_coaching_fact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "app_coaching_fact_orgId_reach_idx" ON "app_coaching_fact"("orgId", "reach");

-- CreateIndex
CREATE INDEX "app_coaching_fact_projectId_idx" ON "app_coaching_fact"("projectId");

-- CreateIndex
CREATE INDEX "app_coaching_fact_originProjectId_idx" ON "app_coaching_fact"("originProjectId");

-- CreateIndex
CREATE INDEX "app_coaching_fact_sourceAssessmentId_idx" ON "app_coaching_fact"("sourceAssessmentId");

-- AddForeignKey
ALTER TABLE "app_coaching_fact" ADD CONSTRAINT "app_coaching_fact_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_coaching_fact" ADD CONSTRAINT "app_coaching_fact_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "app_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_coaching_fact" ADD CONSTRAINT "app_coaching_fact_originProjectId_fkey" FOREIGN KEY ("originProjectId") REFERENCES "app_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_coaching_fact" ADD CONSTRAINT "app_coaching_fact_sourceAssessmentId_fkey" FOREIGN KEY ("sourceAssessmentId") REFERENCES "app_assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A project's own facts, and only those, name the project (see the header).
ALTER TABLE "app_coaching_fact"
  ADD CONSTRAINT "app_coaching_fact_reach_project" CHECK (
    ("reach" = 'PROJECT') = ("projectId" IS NOT NULL)
  );

-- AddForeignKey (hand-written, see the header)
ALTER TABLE "app_coaching_fact" ADD CONSTRAINT "app_coaching_fact_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- app_coaching_fact
CREATE POLICY "org_isolation" ON "app_coaching_fact"
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "orgId" = NULLIF(current_setting('app.current_org', true), '')
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "orgId" = NULLIF(current_setting('app.current_org', true), '')
  );

-- Follow the install's tenancy switch (see the header).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = to_regclass(format('%I.ai_agent', current_schema())) AND relrowsecurity
  ) THEN
    ALTER TABLE "app_coaching_fact" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "app_coaching_fact" FORCE ROW LEVEL SECURITY;
  END IF;
END
$$;
