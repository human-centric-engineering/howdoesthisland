import type { Metadata } from 'next';
import Link from 'next/link';

import { BreadcrumbLabel } from '@/components/admin/breadcrumb-context';
import { CandidateForm } from '@/components/app/admin/feedback/candidate-form';
import { FeedbackContextView } from '@/components/app/feedback/feedback-context-view';
import { FieldHelp } from '@/components/ui/field-help';
import { requireServerData } from '@/lib/api/server-load';
import {
  ADMIN_FEEDBACK_ENDPOINT,
  ADMIN_FEEDBACK_PATH,
  adminFeedbackContextSchema,
  adminFeedbackReportSchema,
} from '@/lib/app/feedback/wire';

export const metadata: Metadata = {
  title: 'What a report is about',
  description: 'The review, copy and conversation behind a feedback report, shared by its writer.',
};

/**
 * Admin — what one feedback report is about (t-118): the review with its
 * copy, the rewrite and the conversation, only with the writer's agreement.
 *
 * Thin server shell over `GET /api/v1/admin/feedback/{id}/context`, which
 * checks the agreement on every read and logs it. Platform admins only, as
 * the route is. A report that does not exist is the not-found page; one the
 * team may not see says why.
 *
 * After it, marking the report as a calibration candidate (t-119), read from
 * `GET /api/v1/admin/feedback/{id}`: offered while the team can see the
 * review, and taking a mark off always.
 */
export default async function FeedbackContextPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = `${ADMIN_FEEDBACK_ENDPOINT}/${encodeURIComponent(id)}`;
  const [{ data }, { data: reportData }] = await Promise.all([
    requireServerData<unknown>(`${base}/context`, { notFound: true }),
    requireServerData<unknown>(base, { notFound: true }),
  ]);
  const answer = adminFeedbackContextSchema.parse(data);
  const report = adminFeedbackReportSchema.parse(reportData);

  return (
    <div className="space-y-6">
      {/* The header names the page, not the report's id. */}
      <BreadcrumbLabel segment={id} label="What it’s about" />
      <header className="space-y-1">
        <p className="text-sm">
          <Link href={ADMIN_FEEDBACK_PATH} className="text-primary hover:underline">
            Back to the feedback inbox
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">
          What this report is about{' '}
          <FieldHelp title="Why you can see this">
            <p>
              The writer let the team see the review, their copy and the conversation behind this
              report, and saw exactly this before agreeing. They can withdraw it at any time, and
              leaving the workspace withdraws it too.
            </p>
            <p className="mt-2">
              It is read live each time and never copied, and each look is logged.
            </p>
          </FieldHelp>
        </h1>
      </header>
      <FeedbackContextView answer={answer} viewer="team" />
      {/* After the review: the note is written once it has been read. */}
      <CandidateForm report={report} />
    </div>
  );
}
