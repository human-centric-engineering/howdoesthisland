/**
 * The guard options every writer feedback route shares (t-114), and the
 * refusal of API keys.
 *
 * Feedback is a person's, sent from the app: a key belongs to a workspace's
 * integration and has nothing to say on its own behalf, so the routes want
 * a browser session.
 */
import { ForbiddenError } from '@/lib/api/errors';
import { isApiKeySession } from '@/lib/auth/api-keys';
import type { AuthSession } from '@/lib/auth/guards';

export const FEEDBACK_OWNERSHIP = {
  ownership: {
    decidedBy: 'self',
    because:
      'Reads and writes only the caller’s own reports, by their user id in every query; another writer’s reads as not found.',
  },
} as const;

/** 403 for an API key: feedback is sent by a person, from a browser session. */
export function refuseApiKey(session: AuthSession): void {
  if (isApiKeySession(session)) {
    throw new ForbiddenError('Sending feedback requires a browser session');
  }
}

/** The feedback inbox's guard options (t-117): platform admins, every writer's reports. */
export const FEEDBACK_INBOX_OWNERSHIP = {
  // Ownership: no ownership decision — a vendor surface, platform admin only. See RouteOwnership in lib/auth/guards.ts.
  ownership: {
    decidedBy: 'nothing',
    because:
      'The inbox is the HowDoesThisLand team’s read of every report sent to the platform; the guard limits it to platform admins, and an org admin is refused.',
  },
} as const;

/**
 * The guard options of the admin's read of what a report is about (t-118):
 * platform admins, and only with the writer's agreement, which the service
 * checks on every read (`lib/app/feedback/context.ts`).
 */
export const FEEDBACK_CONTEXT_OWNERSHIP = {
  // Ownership: no ownership decision — a vendor surface, platform admin only. See RouteOwnership in lib/auth/guards.ts.
  ownership: {
    decidedBy: 'nothing',
    because:
      'A platform admin reads what a writer’s report is about only while that writer’s agreement on the report stands; the guard limits it to platform admins, and an org admin is refused.',
  },
} as const;

/**
 * The guard options of marking a report as a calibration candidate (t-119):
 * platform admins, and only while the writer lets the team see its review,
 * which the service checks (`markCandidate`).
 */
export const FEEDBACK_CANDIDATE_OWNERSHIP = {
  // Ownership: no ownership decision — a vendor surface, platform admin only. See RouteOwnership in lib/auth/guards.ts.
  ownership: {
    decidedBy: 'nothing',
    because:
      'A platform admin marks a writer’s report as a calibration candidate only while that writer lets the team see its review; the guard limits it to platform admins, and an org admin is refused.',
  },
} as const;
