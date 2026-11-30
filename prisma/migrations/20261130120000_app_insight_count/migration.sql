-- t-121: how many times each action that leaves no row happened in a
-- workspace on one day, for the Insights page's friction figures
-- (.context/app/insights.md). A metric and a count: no person, no content.
--
-- Generated with `prisma migrate diff` from the previous schema to this one
-- (schema to schema, as 20261130100000_app_insight_fact was), and read:
-- no drops.
--
-- The table is tenant-owned: it takes the `org_isolation` policy
-- (lib/tenancy/isolation.ts orgIsolationPolicySql(), verbatim), and the block
-- at the end follows the install's tenancy switch as
-- `20261114180010_app_assessments` does.
-- CreateEnum
CREATE TYPE "InsightMetric" AS ENUM ('QUICK_SCAN_SIGNED_IN', 'QUICK_SCAN_SIGNED_OUT', 'INTAKE_REFUSED', 'REVIEW_REFUSED_CREDITS', 'REVIEW_REFUSED_BUDGET', 'REWRITE_REFUSED_CREDITS', 'REWRITE_REFUSED_BUDGET', 'REVIEW_DELETED_RUNNING', 'REVIEW_DELETED_SOON', 'REVIEW_DELETED_LATER', 'REVIEW_KEPT_NOWHERE', 'REPORT_OPENED', 'REPORT_PDF_DOWNLOADED', 'COACHING_STARTED');

-- CreateTable
CREATE TABLE "app_insight_count" (
    "id" TEXT NOT NULL,
    "orgId" TEXT,
    "day" DATE NOT NULL,
    "metric" "InsightMetric" NOT NULL,
    "count" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_insight_count_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "app_insight_count_metric_day_idx" ON "app_insight_count"("metric", "day");

-- CreateIndex
CREATE UNIQUE INDEX "app_insight_count_orgId_day_metric_key" ON "app_insight_count"("orgId", "day", "metric");

-- AddForeignKey
ALTER TABLE "app_insight_count" ADD CONSTRAINT "app_insight_count_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- app_insight_count
CREATE POLICY "org_isolation" ON "app_insight_count"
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
    ALTER TABLE "app_insight_count" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "app_insight_count" FORCE ROW LEVEL SECURITY;
  END IF;
END
$$;
