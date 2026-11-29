-- t-117: the feedback inbox's status note (.context/app/feedback.md). A
-- platform admin moves a report through new → triaged → actioned / won't do
-- with an optional note on where it stands, and the date it last moved.
--
-- Written by hand in the shape `prisma migrate diff` gives two new nullable
-- columns. Existing reports keep no note and no date.

-- AlterTable
ALTER TABLE "app_feedback_report" ADD COLUMN     "statusChangedAt" TIMESTAMP(3),
ADD COLUMN     "statusNote" TEXT;
