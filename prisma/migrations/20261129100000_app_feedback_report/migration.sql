-- t-114: what writers tell the platform: a review or a rewrite that doesn't
-- land, a request, a bug (.context/app/feedback.md).
--
-- Generated with `prisma migrate diff` from the previous schema to this one
-- (schema to schema, as 20261128200000_app_coaching_fact was), and read: no
-- drops.
--
-- Added by hand (B11; a Prisma relation would edit core's schema). Each is
-- SET NULL because the report outlives what it points at (owner,
-- 2026-11-29): the writer's erasure keeps it, scrubbed
-- (lib/app/feedback/erasure.ts); a workspace's deletion keeps it; and the
-- writer's erasure deletes their conversations, which keeps it without one.
-- - `userId` → "user"
-- - `workspaceId` → "org"
-- - `conversationId` → "ai_conversation"
-- Drift probes for all three in lib/app/db-drift.ts.
--
-- No `org_isolation` policy: the table has no `orgId`. It is `userOwned`
-- (lib/app/tenancy-classification.ts), and every writer route scopes by
-- `userId`.
-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('REVIEW', 'REWRITE', 'REQUEST', 'BUG', 'PRAISE', 'OTHER');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('NEW', 'TRIAGED', 'ACTIONED', 'WONT_DO');

-- CreateTable
CREATE TABLE "app_feedback_report" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "workspaceId" TEXT,
    "kind" "FeedbackKind" NOT NULL,
    "assessmentId" TEXT,
    "rewriteId" TEXT,
    "section" TEXT,
    "item" TEXT,
    "message" TEXT NOT NULL,
    "summary" TEXT,
    "conversationId" TEXT,
    "reviewAccess" BOOLEAN NOT NULL DEFAULT false,
    "reviewAccessChangedAt" TIMESTAMP(3),
    "status" "FeedbackStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_feedback_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "app_feedback_report_userId_createdAt_idx" ON "app_feedback_report"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "app_feedback_report_status_createdAt_idx" ON "app_feedback_report"("status", "createdAt");

-- CreateIndex
CREATE INDEX "app_feedback_report_assessmentId_idx" ON "app_feedback_report"("assessmentId");

-- CreateIndex
CREATE INDEX "app_feedback_report_rewriteId_idx" ON "app_feedback_report"("rewriteId");

-- AddForeignKey
ALTER TABLE "app_feedback_report" ADD CONSTRAINT "app_feedback_report_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "app_assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_feedback_report" ADD CONSTRAINT "app_feedback_report_rewriteId_fkey" FOREIGN KEY ("rewriteId") REFERENCES "app_rewrite"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- AddForeignKey (hand-written, see the header)
ALTER TABLE "app_feedback_report" ADD CONSTRAINT "app_feedback_report_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (hand-written, see the header)
ALTER TABLE "app_feedback_report" ADD CONSTRAINT "app_feedback_report_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "org"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey (hand-written, see the header)
ALTER TABLE "app_feedback_report" ADD CONSTRAINT "app_feedback_report_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
