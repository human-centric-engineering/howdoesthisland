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
