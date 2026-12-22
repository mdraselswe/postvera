"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { ActorContext, PostveraState } from "@/domain/postvera/types";
import { useT } from "@/i18n/client";
import {
  ALL_WORKSPACES,
  filterStateByWorkspace,
  resolveWorkspaceSelection,
  selectedWorkspaceId,
  type WorkspaceSelection,
} from "../shell-logic";

export interface StateResponse {
  actor: ActorContext;
  onboardingRequired: boolean;
  state: PostveraState | null;
  /** Aggregate revision this state was read at; sent back on actions. */
  revision: number | null;
  /** Safe integration-config booleans (no secret values). */
  integrations?: { meta: boolean; tiktok: boolean; email: boolean; mediaStorage: boolean };
}

/** Error thrown by act() on a 409 state_conflict (already toasted+refreshed). */
export class StateConflictError extends Error {
  readonly code = "state_conflict";
}

/**
 * Toast an act() failure once. A state conflict was already toasted (with a
 * stable id) and refreshed inside act(), so callers must not toast it again.
 */
export function toastActionError(error: unknown): void {
  if (error instanceof StateConflictError) return;
  toast.error(error instanceof Error ? error.message : "Action failed");
}

export interface PostveraContextValue {
  data: StateResponse | null;
  /** HTTP status of the failed state load, when it failed. */
  errorStatus: number | null;
  loading: boolean;
  actorId: string;
  switchActor: (nextActor: string) => Promise<void>;
  act: (payload: Record<string, unknown>) => Promise<StateResponse & { result?: unknown }>;
  reload: () => Promise<void>;
  /** "all" or a workspace id the actor is authorized for. */
  selection: WorkspaceSelection;
  setSelection: (next: WorkspaceSelection) => void;
  selectedWorkspaceId: string | null;
  /** Scoped state filtered to the selection (null until loaded/onboarded). */
  filteredState: PostveraState | null;
  /** Entity to scroll to and ring, as `kind:id` (search/notification). */
  highlight: string | null;
  setHighlight: (next: string | null) => void;
}

const PostveraContext = createContext<PostveraContextValue | null>(null);

const DEMO_ACTOR_KEY = "postvera-demo-actor";
const workspaceStorageKey = (actor: ActorContext) =>
  `postvera-workspace:${actor.organizationId}:${actor.userId}`;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode etc.: selection still lives in the URL/state.
  }
}

/** Reflect the selection in the URL without a navigation/refetch. */
function syncWorkspaceParam(selection: WorkspaceSelection): void {
  const url = new URL(window.location.href);
  if (selection === ALL_WORKSPACES) url.searchParams.delete("workspace");
  else url.searchParams.set("workspace", selection);
  window.history.replaceState(window.history.state, "", url);
}

async function fetchState(actorId: string): Promise<StateResponse> {
  const response = await fetch("/api/postvera/state", {
    headers: { "x-postvera-demo-actor": actorId },
    cache: "no-store",
  });
  if (!response.ok) {
    const error = new Error("state") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return (await response.json()) as StateResponse;
}

/**
 * Single source of truth for the app shell and every dashboard: one state
 * fetch, the demo-actor switch, workspace selection (URL + localStorage,
 * validated against authorized workspaces) and search highlighting.
 */
export function PostveraStateProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const [data, setData] = useState<StateResponse | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [actorOverride, setActorOverride] = useState<string | null>(null);
  const [override, setOverride] = useState<{ actorKey: string; selection: WorkspaceSelection } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  const load = async (nextActor: string) => {
    try {
      const body = await fetchState(nextActor);
      setData(body);
      setErrorStatus(null);
    } catch (error) {
      setErrorStatus((error as { status?: number }).status ?? 0);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const storedActor = readStorage(DEMO_ACTOR_KEY) ?? "demo-agency-owner";
    fetchState(storedActor)
      .then((body) => {
        if (!cancelled) {
          setData(body);
          const highlightParam = new URLSearchParams(window.location.search).get("highlight");
          if (highlightParam) setHighlight(highlightParam);
        }
      })
      .catch((error: { status?: number }) => {
        if (!cancelled) setErrorStatus(error.status ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const actor = data?.actor ?? null;
  const actorId = actorOverride ?? actor?.userId ?? "demo-agency-owner";
  const actorKey = actor ? `${actor.organizationId}:${actor.userId}` : null;
  const workspaces = data?.state?.workspaces ?? [];

  // Selection is derived: an explicit choice for this actor wins, then
  // the URL, then the stored preference. Anything unauthorized falls
  // back instead of leaking. (Window reads are safe here: data only
  // arrives after hydration, so server HTML never depends on them.)
  const selection: WorkspaceSelection = !data?.state
    ? ALL_WORKSPACES
    : override && override.actorKey === actorKey
      ? resolveWorkspaceSelection(workspaces, override.selection, null)
      : resolveWorkspaceSelection(
          workspaces,
          new URLSearchParams(window.location.search).get("workspace"),
          actor ? readStorage(workspaceStorageKey(actor)) : null,
        );

  // Canonicalize the URL param once the authorized workspaces are known
  // (drops unauthorized ids, omits the param for "all workspaces").
  useEffect(() => {
    if (!data?.state) return;
    const param = new URLSearchParams(window.location.search).get("workspace");
    const desired = selection === ALL_WORKSPACES ? null : selection;
    if (param !== desired) syncWorkspaceParam(selection);
  }, [data, selection, pathname]);

  // Back/forward: adopt the workspace from the URL being restored.
  useEffect(() => {
    const onPopState = () => {
      if (!actorKey) return;
      const param = new URLSearchParams(window.location.search).get("workspace");
      setOverride({ actorKey, selection: param ?? ALL_WORKSPACES });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [actorKey]);

  // Scroll the searched/notified entity into view and ring it briefly.
  useEffect(() => {
    if (!highlight || !data?.state) return;
    let attempts = 0;
    let cleanup: (() => void) | undefined;
    const timer = window.setInterval(() => {
      attempts += 1;
      const element = document.getElementById(`pv-${highlight.replace(":", "-")}`);
      if (element) {
        window.clearInterval(timer);
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        element.classList.add("ring-2", "ring-primary");
        const remove = window.setTimeout(() => element.classList.remove("ring-2", "ring-primary"), 3000);
        cleanup = () => window.clearTimeout(remove);
      } else if (attempts >= 20) {
        window.clearInterval(timer);
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      cleanup?.();
    };
  }, [highlight, data, pathname]);

  const setSelection = (next: WorkspaceSelection) => {
    const resolved = resolveWorkspaceSelection(workspaces, next, null);
    if (actorKey) setOverride({ actorKey, selection: resolved });
    if (actor) writeStorage(workspaceStorageKey(actor), resolved);
    syncWorkspaceParam(resolved);
  };

  const switchActor = async (nextActor: string) => {
    setActorOverride(nextActor);
    writeStorage(DEMO_ACTOR_KEY, nextActor);
    // The new actor resolves from their own stored preference, not the
    // previous actor's URL selection.
    syncWorkspaceParam(ALL_WORKSPACES);
    await load(nextActor);
  };

  const act: PostveraContextValue["act"] = async (payload) => {
    const response = await fetch("/api/postvera/action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-postvera-demo-actor": actorId,
      },
      // Optimistic concurrency: the server rejects strict actions based on
      // a stale revision with 409 state_conflict instead of overwriting.
      body: JSON.stringify(
        data?.revision === null || data?.revision === undefined
          ? payload
          : { ...payload, expectedRevision: data.revision },
      ),
    });
    const body = (await response.json()) as StateResponse & {
      result?: unknown;
      error?: string;
      code?: string;
    };
    if (!response.ok) {
      if (response.status === 409 && body.code === "state_conflict") {
        // Refresh to the winning state and tell the user; form inputs are
        // local component state, so nothing they typed is lost.
        toast.error(t("app.stateConflict"), { id: "postvera-state-conflict" });
        await load(actorId);
        throw new StateConflictError(t("app.stateConflict"));
      }
      throw new Error(body.error ?? "Action failed");
    }
    const normalized = { ...body, onboardingRequired: body.onboardingRequired ?? false };
    setData(normalized);
    setErrorStatus(null);
    return normalized;
  };

  const value: PostveraContextValue = {
    data,
    errorStatus,
    loading: !data && errorStatus === null,
    actorId,
    switchActor,
    act,
    reload: () => load(actorId),
    selection,
    setSelection,
    selectedWorkspaceId: selectedWorkspaceId(selection),
    filteredState: data?.state ? filterStateByWorkspace(data.state, selection) : null,
    highlight,
    setHighlight,
  };

  return <PostveraContext value={value}>{children}</PostveraContext>;
}

export function usePostvera(): PostveraContextValue {
  const value = useContext(PostveraContext);
  if (!value) throw new Error("usePostvera must be used inside PostveraStateProvider");
  return value;
}
