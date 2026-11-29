/**
 * App authenticated-nav override.
 *
 * **Fork-owned scaffold** — Sunrise ships this `null` (= use the platform
 * default) and does NOT change this file after release, so your edits here merge
 * cleanly on upgrade (the stable contract is this file's export, not its value).
 * Treat it like the landing page: a starting point you're expected to modify.
 *
 * This is the seam that stops an app's own product from being unreachable: the
 * header a signed-in user sees. Pair it with `lib/app/auth-landing.ts`, which
 * decides where they land after login, signup, invite acceptance or email
 * verification — a nav link with no matching landing route still leaves the
 * post-login page pointing at the stock dashboard.
 *
 * Forks OWN this list, so the model is *replacement*, not append: set it to a
 * non-null `ProtectedNavItem[]` and it **replaces** the platform default
 * wholesale (remove/rename/reorder freely). Leave it `null` to keep the default.
 * To add a link while keeping the platform ones, spread
 * `DEFAULT_PROTECTED_NAV` — see the note on it about what spreading pins.
 *
 * Auto-wired: `components/layouts/protected-nav.tsx` reads `protectedNavItems`.
 * The `next/link` / active-state / admin-filtering glue stays in that platform
 * component, so `adminOnly: true` keeps working on a fork's own items.
 *
 * Boundary-clean: type-only import, so this stays within the `lib/app/**`
 * framework-agnostic boundary.
 *
 * Full guide: CUSTOMIZATION.md §4 · lib/protected-nav/types.ts
 */
import type { ProtectedNavItem } from '@/lib/protected-nav/types';

/** Authenticated header nav. `null` = platform default; a non-null array replaces it. */
export const protectedNavItems: ProtectedNavItem[] | null = [
  // HowDoesThisLand: /home replaces Sunrise's dashboard as the landing (D22).
  // Text only: the Galley Proof nav has no icons.
  { href: '/home', label: 'Home', exact: true },
  // Start a review and watch it come in (t-78).
  { href: '/assess', label: 'Assess' },
  // The workspace's projects: each one's brief and defaults (t-71).
  { href: '/projects', label: 'Projects' },
  // The workspace's usage this month against its budget (t-48).
  { href: '/usage', label: 'Usage' },
  // Requests, ideas and bugs not tied to a review (t-115).
  { href: '/feedback', label: 'Feedback' },
  { href: '/profile', label: 'Profile' },
  { href: '/settings', label: 'Settings' },
  { href: '/admin', label: 'Admin', adminOnly: true },
];
