-- t-116: one report per feedback conversation (.context/app/feedback.md). A
-- writer who confirms a summary twice (a double click, a retried request)
-- gets one report and a 409 for the second, rather than two reports.
--
-- Written by hand in the shape `prisma migrate diff` gives a new `@unique`.
-- Postgres lets any number of rows hold NULL under a unique index, so the
-- reports sent without a conversation are untouched.

-- CreateIndex
CREATE UNIQUE INDEX "app_feedback_report_conversationId_key" ON "app_feedback_report"("conversationId");
