/**
 * The link to Your feedback (`/settings/feedback`, t-115) at the foot of
 * `/settings`, through the account-sections seam
 * (`lib/app/account-sections.ts`). The seam renders a section, not a page,
 * so the list has a page of its own and this points at it, as the API keys
 * section does.
 */
import Link from 'next/link';
import { MessageSquare } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { AccountSectionProps } from '@/lib/account-sections/registry';
import { YOUR_FEEDBACK_PAGE } from '@/components/app/feedback/schemas';

export function YourFeedbackSection(_props: AccountSectionProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <MessageSquare className="h-5 w-5" aria-hidden="true" />
          Your feedback
        </CardTitle>
        <CardDescription>
          What you have sent the HowDoesThisLand team, and whether they may look at the review
          behind it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link href={YOUR_FEEDBACK_PAGE}>See your feedback</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
