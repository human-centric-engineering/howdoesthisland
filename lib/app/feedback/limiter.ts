/**
 * The per-writer cap on sending feedback (t-114).
 *
 * The proxy's `/api/v1/**` section cap counts every request; this counts
 * reports, so a script cannot fill the inbox the team reads. A handler-level
 * limiter keyed on the user, as `lib/app/assessments/api/limiter.ts` is: in
 * memory, per process, like the app's other caps (idea #9 moves them all to
 * the shared store together).
 */
import { SECURITY_CONSTANTS } from '@/lib/security/constants';
import { createRateLimiter } from '@/lib/security/rate-limit';

/** Reports one writer may send in an hour. Far past what a person writes. */
export const FEEDBACK_REPORTS_PER_HOUR = 30;

export const feedbackLimiter = createRateLimiter({
  interval: 60 * 60_000,
  maxRequests: FEEDBACK_REPORTS_PER_HOUR,
  uniqueTokenPerInterval: SECURITY_CONSTANTS.RATE_LIMIT.MAX_UNIQUE_TOKENS,
});
