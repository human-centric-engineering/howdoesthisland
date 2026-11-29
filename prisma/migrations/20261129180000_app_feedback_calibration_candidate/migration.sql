-- t-119: a feedback report marked as a calibration candidate
-- (.context/app/feedback.md, .context/app/calibration.md). A platform admin
-- marks a disputed review the writer let the team see, with a note on what
-- the judges should have said. Nothing of the review is stored.
--
-- Written by hand in the shape `prisma migrate diff` gives a defaulted
-- boolean and two nullable columns. Existing reports are not candidates.

-- AlterTable
ALTER TABLE "app_feedback_report" ADD COLUMN     "calibrationCandidate" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "calibrationMarkedAt" TIMESTAMP(3),
ADD COLUMN     "calibrationNote" TEXT;
