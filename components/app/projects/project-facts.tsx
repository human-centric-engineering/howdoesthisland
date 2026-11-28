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
 * Deleting asks first: it applies to every review that reads the fact,
 * in every project its reach covers, and takes it out of the record of what
 * earlier reviews read. Nothing here can make it again.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Pencil, Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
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
import { useCommittedDialog } from '@/lib/hooks/use-committed-dialog';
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
            {/* On a phone the rows wrap, so it sits at the start instead. */}
            <div className="text-muted-foreground flex w-40 items-center gap-1 text-xs font-medium sm:mr-[7.25rem] sm:ml-auto">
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
  const [confirming, setConfirming] = useState(false);
  const removal = useSaveFailure({
    fallback: 'The fact could not be deleted. Try again in a moment.',
    fields: NO_SERVER_FIELDS,
  });
  const removeDialog = useCommittedDialog({
    open: confirming,
    pending: busy === 'delete',
    onClose: () => setConfirming(false),
    clear: removal.clear,
  });
  const endpoint = projectFactEndpoint(projectId, fact.id);
  const from =
    fact.fromProject && fact.fromProject.id !== projectId
      ? `Saved in ${fact.fromProject.name}`
      : null;

  const run = async (what: 'statement' | 'reach', send: () => Promise<unknown>) => {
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

  const remove = async () => {
    removal.clear();
    setBusy('delete');
    try {
      await apiClient.delete<unknown>(endpoint);
      setConfirming(false);
      router.refresh();
    } catch (err) {
      // Shown in the dialog, which stays open so it can be read.
      removal.report(err);
    } finally {
      setBusy(null);
    }
  };
  const reachWord =
    fact.reach === 'project'
      ? 'this project'
      : fact.reach === 'projects'
        ? 'every project'
        : 'every review in the workspace';

  return (
    <li className="space-y-2 px-3 py-2">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          {editing ? (
            <div className="space-y-2">
              <div className="text-muted-foreground flex items-center gap-1 text-xs font-medium">
                <span>Edit the fact</span>
                <FieldHelp title="Editing a fact" ariaLabel="About editing a fact">
                  <p>
                    Up to {MAX_FACT_STATEMENT} characters, in your own words. Every review that
                    reads it from now on is given the new words.
                  </p>
                  <p>
                    Reviews that already read it keep the words they were given. To take a
                    fact&apos;s words out of those too, delete it.
                  </p>
                </FieldHelp>
              </div>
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
        {/* Kept in place while editing, unseen, so the column stays under its heading. */}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={editing ? 'invisible' : undefined}
          aria-hidden={editing || undefined}
          tabIndex={editing ? -1 : undefined}
          disabled={busy !== null || editing}
          onClick={() => {
            setDraft(fact.statement);
            setEditing(true);
          }}
          aria-label={`Edit: ${fact.statement}`}
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <AlertDialog open={confirming} onOpenChange={removeDialog.onOpenChange}>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={() => setConfirming(true)}
              aria-label={`Delete, for every review that reads it: ${fact.statement}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this fact?</AlertDialogTitle>
              <AlertDialogDescription>
                &ldquo;{fact.statement}&rdquo; is read by {reachWord}. Deleting it stops every
                review there being given it, and takes it out of the record of what earlier reviews
                read. Anything a reviewer or the editor wrote that quotes it stays. It can&rsquo;t
                be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <SaveError failure={removal.failure} />
            <AlertDialogFooter>
              <AlertDialogCancel {...removeDialog.cancelProps}>Cancel</AlertDialogCancel>
              {/* Closes only on success, so a failure stays readable here. */}
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                {...removeDialog.actionProps()}
                onClick={(e) => removeDialog.confirm(e, remove)}
              >
                {busy === 'delete' ? 'Deleting…' : 'Delete'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <SaveError failure={failure.failure} />
    </li>
  );
}
