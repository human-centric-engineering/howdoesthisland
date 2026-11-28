'use client';

/**
 * A project's saved facts (t-109): the facts its reviews are given, so what
 * is kept is visible. Each can be edited, deleted, or given another reach.
 *
 * The list is `GET /api/v1/projects/{id}/facts`: the project's own facts,
 * then those kept for every project, then those kept for every review. Facts
 * are saved while being coached (t-110); there is no add here.
 *
 * Every change is one call (`PATCH …/facts/{factId}` with a statement or a
 * reach, `DELETE …/facts/{factId}`), then the page refreshes, so the list
 * reads as the API holds it. A fact made another project's own (from that
 * project's page) leaves this list, which is what its reach now says.
 * Deleting needs no confirmation of its own: it says it applies to every
 * review that reads the fact, and the fact can be confirmed again.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Pencil, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FieldHelp } from '@/components/ui/field-help';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SaveError } from '@/components/forms/form-error';
import { apiClient } from '@/lib/api/client';
import { NO_SERVER_FIELDS, useSaveFailure } from '@/lib/hooks/use-save-failure';
import {
  factReachSchema,
  MAX_FACT_STATEMENT,
  type FactReachWire,
  type FactWire,
} from '@/lib/app/coaching/wire';
import { projectFactEndpoint } from '@/components/app/projects/schemas';

/** The reach options, in the order the writer reads them, narrowest first. */
export const REACH_LABEL: Record<FactReachWire, string> = {
  project: 'This project',
  projects: 'Every project',
  workspace: 'Every review',
};

const REACHES: readonly FactReachWire[] = ['project', 'projects', 'workspace'];

export interface ProjectFactsProps {
  projectId: string;
  facts: FactWire[];
}

export function ProjectFacts({ projectId, facts }: ProjectFactsProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saved facts</CardTitle>
        <CardDescription>
          Facts you confirmed while being coached: a customer&apos;s result, a reader&apos;s
          objection, someone&apos;s role. The AI reviewers and the editor are given the ones that
          reach this project, so later reviews do not ask for them again.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {facts.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No saved facts reach this project yet. When coaching asks you for one, you can keep your
            answer.
          </p>
        ) : (
          <>
            {/* Over the reach column: as wide as its picker, clear of the two buttons after it. */}
            <div className="text-muted-foreground mr-[7.25rem] ml-auto flex w-40 items-center gap-1 text-xs font-medium">
              <span>Read by</span>
              <FieldHelp title="Which reviews read a fact" ariaLabel="About who reads a fact">
                <p>
                  <b>This project</b>: reviews in this project only. New facts start here.
                </p>
                <p>
                  <b>Every project</b>: a review in any of the workspace&apos;s projects.
                </p>
                <p>
                  <b>Every review</b>: every review in the workspace, in a project or not.
                </p>
                <p>
                  You can change it at any time. A fact for every project or every review stays when
                  the project it came from is gone.
                </p>
              </FieldHelp>
            </div>
            <ul className="divide-y rounded-md border" aria-label="Saved facts">
              {facts.map((fact) => (
                <FactRow key={fact.id} projectId={projectId} fact={fact} />
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function FactRow({ projectId, fact }: { projectId: string; fact: FactWire }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fact.statement);
  const [busy, setBusy] = useState<'statement' | 'reach' | 'delete' | null>(null);
  const failure = useSaveFailure({
    fallback: 'The fact could not be changed. Try again in a moment.',
    fields: NO_SERVER_FIELDS,
  });
  const endpoint = projectFactEndpoint(projectId, fact.id);
  const from =
    fact.fromProject && fact.fromProject.id !== projectId
      ? `Saved in ${fact.fromProject.name}`
      : null;

  const run = async (what: 'statement' | 'reach' | 'delete', send: () => Promise<unknown>) => {
    failure.clear();
    setBusy(what);
    try {
      await send();
      router.refresh();
      return true;
    } catch (err) {
      failure.report(err);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const statement = draft.trim();
    if (!statement) {
      failure.show('A fact needs some words. Delete it instead if it no longer holds.');
      return;
    }
    if (await run('statement', () => apiClient.patch<unknown>(endpoint, { body: { statement } }))) {
      setEditing(false);
    }
  };

  const reachTo = (reach: FactReachWire) => {
    if (reach === fact.reach) return;
    void run('reach', () => apiClient.patch<unknown>(endpoint, { body: { reach } }));
  };

  const remove = () => void run('delete', () => apiClient.delete<unknown>(endpoint));

  return (
    <li className="space-y-2 px-3 py-2">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="space-y-2">
              <Textarea
                aria-label="Fact"
                value={draft}
                maxLength={MAX_FACT_STATEMENT}
                rows={2}
                onChange={(event) => setDraft(event.target.value)}
                disabled={busy !== null}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void save()}
                  disabled={busy !== null}
                >
                  {busy === 'statement' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => {
                    setDraft(fact.statement);
                    setEditing(false);
                    failure.clear();
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm">{fact.statement}</p>
          )}
          {from ? <p className="text-muted-foreground mt-1 text-xs">{from}</p> : null}
        </div>
        <Select
          value={fact.reach}
          onValueChange={(value) => {
            const reach = factReachSchema.safeParse(value);
            if (reach.success) reachTo(reach.data);
          }}
        >
          <SelectTrigger
            className="w-40"
            aria-label={`Read by, for: ${fact.statement}`}
            disabled={busy !== null}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REACHES.map((reach) => (
              <SelectItem key={reach} value={reach}>
                {REACH_LABEL[reach]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {editing ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              setDraft(fact.statement);
              setEditing(true);
            }}
            aria-label={`Edit: ${fact.statement}`}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy !== null}
          onClick={remove}
          aria-label={`Delete, for every review that reads it: ${fact.statement}`}
        >
          {busy === 'delete' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Trash2 className="h-4 w-4" />
          )}
        </Button>
      </div>
      <SaveError failure={failure.failure} />
    </li>
  );
}
