-- t-120: what each finished review, rewrite, comparison, batch and share
-- leaves behind for the Insights page, so its figures outlive the retention
-- purge (.context/app/insights.md); and which member of a comparison joined
-- as the review it already was.
--
-- Generated with `prisma migrate diff` from the previous schema to this one
-- (schema to schema, as 20261128200000_app_coaching_fact was), and read:
-- no drops.
--
-- Added by hand:
-- - `app_insight_fact_one_source` CHECK: at most one source column is set.
--   Exactly one is at write; a purge or delete then sets it null.
-- - Backfilling `reused` on the members already stored: a member whose review
--   was made more than a minute before its set existed already (a comparison
--   writes its new reviews and the set in one transaction, milliseconds apart).
--   From here on `createComparison` sets it.
-- Drift probe for the CHECK in lib/app/db-drift.ts.
--
-- The table is tenant-owned: it takes the `org_isolation` policy
-- (lib/tenancy/isolation.ts orgIsolationPolicySql(), verbatim), and the block
-- at the end follows the install's tenancy switch as
-- `20261114180010_app_assessments` does.
-- CreateEnum
CREATE TYPE "InsightFactKind" AS ENUM ('REVIEW', 'REWRITE', 'COMPARISON', 'BATCH', 'SHARE');

-- AlterTable
ALTER TABLE "app_assessment_set_member" ADD COLUMN     "reused" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "app_insight_fact" (
    "id" TEXT NOT NULL,
    "orgId" TEXT,
    "kind" "InsightFactKind" NOT NULL,
    "assessmentId" TEXT,
    "rewriteId" TEXT,
    "setId" TEXT,
    "shareId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "status" TEXT,
    "via" "AssessmentVia",
    "profile" TEXT,
    "setKind" "AssessmentSetKind",
    "frameworkVersionId" TEXT,
    "projectId" TEXT,
    "overall" DOUBLE PRECISION,
    "appeals" JSONB,
    "baseOverall" DOUBLE PRECISION,
    "baseAppeals" JSONB,
    "judgeFailures" INTEGER,
    "errorCode" TEXT,
    "members" INTEGER,
    "focus" TEXT,
    "coached" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_insight_fact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_insight_fact_assessmentId_key" ON "app_insight_fact"("assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "app_insight_fact_rewriteId_key" ON "app_insight_fact"("rewriteId");

-- CreateIndex
CREATE UNIQUE INDEX "app_insight_fact_setId_key" ON "app_insight_fact"("setId");

-- CreateIndex
CREATE UNIQUE INDEX "app_insight_fact_shareId_key" ON "app_insight_fact"("shareId");

-- CreateIndex
CREATE INDEX "app_insight_fact_kind_occurredAt_idx" ON "app_insight_fact"("kind", "occurredAt");

-- CreateIndex
CREATE INDEX "app_insight_fact_orgId_kind_occurredAt_idx" ON "app_insight_fact"("orgId", "kind", "occurredAt");

-- AddForeignKey
ALTER TABLE "app_insight_fact" ADD CONSTRAINT "app_insight_fact_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_insight_fact" ADD CONSTRAINT "app_insight_fact_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "app_assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_insight_fact" ADD CONSTRAINT "app_insight_fact_rewriteId_fkey" FOREIGN KEY ("rewriteId") REFERENCES "app_rewrite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_insight_fact" ADD CONSTRAINT "app_insight_fact_setId_fkey" FOREIGN KEY ("setId") REFERENCES "app_assessment_set"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_insight_fact" ADD CONSTRAINT "app_insight_fact_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "app_report_share"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- At most one source per fact (see the header).
ALTER TABLE "app_insight_fact"
  ADD CONSTRAINT "app_insight_fact_one_source" CHECK (
    num_nonnulls("assessmentId", "rewriteId", "setId", "shareId") <= 1
  );

-- The members stored before this column (see the header).
UPDATE "app_assessment_set_member" AS m
SET "reused" = true
FROM "app_assessment_set" AS s, "app_assessment" AS a
WHERE m."setId" = s."id"
  AND m."assessmentId" = a."id"
  AND a."createdAt" < s."createdAt" - INTERVAL '1 minute';

-- app_insight_fact
CREATE POLICY "org_isolation" ON "app_insight_fact"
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
    ALTER TABLE "app_insight_fact" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "app_insight_fact" FORCE ROW LEVEL SECURITY;
  END IF;
END
$$;
