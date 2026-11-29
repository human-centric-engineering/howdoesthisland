-- t-118: one agreement covers what a feedback report is about
-- (.context/app/feedback.md; owner ruling, 2026-11-29). The writer lets the
-- team see the review with its copy, the rewrite and the feedback
-- conversation, or none of it.
--
-- `reviewAccess` becomes `contextAccess`, and every grant is reset to off,
-- undated, as if never given. A writer who let the team look at the review
-- agreed to the review alone: carrying that over would widen their consent to
-- their conversation without asking. Undated, so the inbox reads it as not
-- granted rather than as withdrawn: the writer withdrew nothing.
--
-- `namedReview` records that a report named a review when it was sent. Until
-- now that was inferred, partly from `reviewAccessChangedAt`, which a
-- conversation-only grant no longer implies. Backfilled with that inference,
-- read before the reset.
--
-- Written by hand: `prisma migrate diff` would drop and re-add the columns,
-- losing the dates.

-- AlterTable
ALTER TABLE "app_feedback_report" ADD COLUMN "namedReview" BOOLEAN NOT NULL DEFAULT false;

UPDATE "app_feedback_report"
SET "namedReview" = (
  "assessmentId" IS NOT NULL
  OR "kind" IN ('REVIEW', 'REWRITE')
  OR "section" IS NOT NULL
  OR "item" IS NOT NULL
  OR "reviewAccessChangedAt" IS NOT NULL
);

ALTER TABLE "app_feedback_report" RENAME COLUMN "reviewAccess" TO "contextAccess";
ALTER TABLE "app_feedback_report" RENAME COLUMN "reviewAccessChangedAt" TO "contextAccessChangedAt";

UPDATE "app_feedback_report"
SET "contextAccess" = false, "contextAccessChangedAt" = NULL
WHERE "contextAccessChangedAt" IS NOT NULL;
