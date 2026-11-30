'use client';

/**
 * Insights — open one workspace's drill-down (t-124), for the page's range.
 * The list is the admin organisations list, read once by the server page:
 * names a platform admin already sees there, never a figure per workspace.
 */
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { FieldHelp } from '@/components/ui/field-help';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { rangeQuery } from '@/components/app/admin/insights/range';
import { adminInsightsWorkspacePath, type InsightsRange } from '@/lib/app/insights/wire';

export interface PickableWorkspace {
  id: string;
  name: string;
  slug: string;
}

export function WorkspacePicker({
  workspaces,
  range,
}: {
  workspaces: PickableWorkspace[];
  range: InsightsRange;
}) {
  const router = useRouter();
  const [orgId, setOrgId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!orgId) return setError('Choose a workspace.');
    setError(null);
    router.push(`${adminInsightsWorkspacePath(orgId)}${rangeQuery(range)}`);
  };

  if (workspaces.length === 0) return null;
  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      className="flex flex-wrap items-end gap-3"
      aria-label="One workspace"
    >
      <div className="space-y-1">
        <Label htmlFor="insights-workspace" className="flex items-center gap-1">
          One workspace
          <FieldHelp title="One workspace's figures">
            <p>
              The same figures for one workspace over this range, exact rather than hidden below 5,
              with each week&rsquo;s mean score and the score lift by project.
            </p>
            <p className="mt-2">
              Still no copy and no reviews: to read one, ask the workspace for support access.
            </p>
          </FieldHelp>
        </Label>
        <Select value={orgId} onValueChange={setOrgId}>
          <SelectTrigger id="insights-workspace" className="w-72">
            <SelectValue placeholder="Choose a workspace…" />
          </SelectTrigger>
          <SelectContent>
            {workspaces.map((w) => (
              <SelectItem key={w.id} value={w.id}>
                {w.name} ({w.slug})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" variant="outline">
        Open
      </Button>
      {error ? (
        <p role="alert" className="text-destructive w-full text-sm">
          {error}
        </p>
      ) : null}
    </form>
  );
}
