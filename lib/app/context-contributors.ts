/**
 * App context-contributor registrations (prompt-context loaders).
 *
 * **Fork-owned scaffold** — Sunrise ships this empty and does NOT change it
 * after release, so your edits here merge cleanly on upgrade (the stable
 * contract is this file's export, not its body). Treat it like the landing
 * page: a starting point you're expected to modify.
 *
 * Auto-wired: `buildContext()` calls this once before its first lookup
 * (server route-handler runtime). Add `registerContextContributor(type,
 * loader)` calls to inject your own `LOCKED CONTEXT` block per turn for a
 * given `contextType`, without editing the core `buildContext` switch.
 *
 * Full guide + example: CUSTOMIZATION.md §4 · .context/orchestration/chat.md
 */
import { registerContextContributor } from '@/lib/orchestration/chat/context-builder';
import { FEEDBACK_DRAFT_CONTEXT } from '@/lib/app/feedback/listener';
import { feedbackDraftContext } from '@/lib/app/feedback/conversation';

export function initAppContextContributors(): void {
  // What a writer's note to the feedback listener is about (t-116,
  // `.context/app/feedback.md`).
  registerContextContributor(FEEDBACK_DRAFT_CONTEXT, feedbackDraftContext);
}
