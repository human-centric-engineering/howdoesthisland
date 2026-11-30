-- t-120 (review round 1): the kind of set a review was run for, kept on the
-- review itself, so Insights still counts a comparison's draft or a batch's
-- item as one after its set is deleted (deleting a set takes its members).
--
-- Generated with `prisma migrate diff` from the previous schema to this one,
-- and read: no drops.
--
-- Added by hand: backfilling the reviews already stored from their set
-- memberships. A member that joined as it was (`reused`, set by the previous
-- migration) was not run for the set, and stays null.

-- AlterTable
ALTER TABLE "app_assessment" ADD COLUMN     "madeFor" "AssessmentSetKind";

-- The reviews stored before this column (see the header).
UPDATE "app_assessment" AS a
SET "madeFor" = s."kind"
FROM "app_assessment_set_member" AS m, "app_assessment_set" AS s
WHERE m."assessmentId" = a."id"
  AND m."setId" = s."id"
  AND m."reused" = false;
