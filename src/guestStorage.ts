import {
  ActiveSessionConflictError,
  MAX_NOTES,
  MAX_SESSIONS,
  MergeLimitError,
  assertSessionLifecycle,
  documentSchemaVersion,
  workspace,
  workspaceV1,
  workspaceV2,
  type Workspace,
  type WorkspaceNote,
  type WorkspaceSession,
  type WorkspaceV1,
  type WorkspaceV2,
} from "../server/workspace";
import { isValidHandle } from "./lib/utils";

export function guestV2Key(h: string): string {
  return "cf-work-v2:" + h.toLowerCase();
}

export function guestV2MetaKey(h: string): string {
  return "cf-work-v2-meta:" + h.toLowerCase();
}

export function guestV1Key(h: string): string {
  return "cf-work:" + h.toLowerCase();
}

export function guestLegacyPlanKey(h: string): string {
  return "cf-plan:" + h.toLowerCase();
}

export function isGuestHandleKey(key: string | null, h: string): boolean {
  if (!key) return false;
  const lower = h.toLowerCase();
  return (
    key === "cf-work-v2:" + lower ||
    key === "cf-work:" + lower ||
    key === "cf-plan:" + lower
  );
}

export function listLocalGuestHandles(
  storage: Storage = localStorage,
): string[] {
  const handles = new Set<string>();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const match = /^cf-(?:work-v2|work|plan):(.+)$/.exec(key);
    if (!match) continue;
    const h = match[1].toLowerCase();
    if (isValidHandle(h)) handles.add(h);
  }
  return [...handles].sort();
}

type GuestMeta = {
  legacyBaseline?: string;
};

function readMeta(h: string, storage: Storage): GuestMeta {
  try {
    const raw = storage.getItem(guestV2MetaKey(h));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") {
      const m = parsed as Record<string, unknown>;
      return typeof m.legacyBaseline === "string"
        ? { legacyBaseline: m.legacyBaseline }
        : {};
    }
    return {};
  } catch {
    return {};
  }
}

function writeMeta(h: string, meta: GuestMeta, storage: Storage): void {
  storage.setItem(guestV2MetaKey(h), JSON.stringify(meta));
}

function legacyFingerprint(
  workRaw: string | null,
  planRaw: string | null,
): string {
  return JSON.stringify({ work: workRaw, plan: planRaw });
}

function parsePlanNotes(raw: string): WorkspaceV1 | null {
  try {
    const parsed = JSON.parse(raw);
    const checked = workspaceV1.safeParse({ notes: parsed, sessions: [] });
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

function parseWorkspaceRaw(raw: string): Workspace | null {
  try {
    const parsed = JSON.parse(raw);
    const checked = workspace.safeParse(parsed);
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

function noteV1Comparable(n: WorkspaceNote): string {
  return JSON.stringify({
    note: n.note,
    mistake: n.mistake,
    assisted: n.assisted,
    stage: n.stage,
    due: n.due,
    reviews: (n.reviews ?? []).map((r) => ({ at: r.at, ok: r.ok })),
  });
}

function sessionV1Comparable(s: WorkspaceSession): string {
  return JSON.stringify({
    state: s.state,
    started: s.started,
    ended: s.ended,
    items: s.items.map((i) => ({
      id: i.p.contestId + "/" + i.p.index,
      done: i.done,
      method: i.method,
      feedback: i.feedback,
    })),
  });
}

export type LegacyNoteConflict = {
  id: string;
  legacyNote: WorkspaceNote;
  currentNote: WorkspaceNote;
  sourceKey: string;
};

export type LegacySessionConflict = {
  id: string;
  legacySession: WorkspaceSession;
  currentSession: WorkspaceSession;
  sourceKey: string;
};

export type LegacyDivergence = {
  fingerprint: string;
  sources: string[];
  legacyOnlyNotes: Record<string, WorkspaceNote>;
  legacyOnlySessions: WorkspaceSession[];
  conflictingNotes: LegacyNoteConflict[];
  conflictingSessions: LegacySessionConflict[];
  malformedKeys: string[];
};

export type GuestReadResult =
  | {
      ok: true;
      doc: Workspace;
      sourceKey: string | null;
      raw: string | null;
      legacyDivergence: LegacyDivergence | null;
    }
  | {
      ok: false;
      error: string;
    };

export function computeLegacyDivergence(
  h: string,
  currentDoc: Workspace,
  sourceKey: string | null,
  storage: Storage = localStorage,
): LegacyDivergence | null {
  const v1Key = guestV1Key(h);
  const planKey = guestLegacyPlanKey(h);
  const v1Raw = storage.getItem(v1Key);
  const planRaw = storage.getItem(planKey);
  if (v1Raw === null && planRaw === null) return null;

  const isV2Active = sourceKey === guestV2Key(h);
  const isV1Active = sourceKey === v1Key;
  if (!isV2Active && !isV1Active) return null;

  const fp = legacyFingerprint(isV2Active ? v1Raw : null, planRaw);
  const meta = readMeta(h, storage);
  if (meta.legacyBaseline === fp) return null;

  const malformedKeys: string[] = [];
  const sources: string[] = [];
  const legacyNotes = new Map<string, { note: WorkspaceNote; key: string }>();
  const legacySessions = new Map<
    string,
    { session: WorkspaceSession; key: string }
  >();

  // Older cf-plan first so cf-work overrides it when both exist
  if (planRaw !== null) {
    const parsedPlan = parsePlanNotes(planRaw);
    if (!parsedPlan) {
      malformedKeys.push(planKey);
    } else {
      sources.push(planKey);
      for (const [pid, n] of Object.entries(parsedPlan.notes)) {
        legacyNotes.set(pid, { note: n, key: planKey });
      }
    }
  }

  if (isV2Active && v1Raw !== null) {
    const parsedWork = parseWorkspaceRaw(v1Raw);
    if (!parsedWork) {
      malformedKeys.push(v1Key);
    } else {
      sources.push(v1Key);
      for (const [pid, n] of Object.entries(parsedWork.notes)) {
        legacyNotes.set(pid, { note: n, key: v1Key });
      }
      for (const s of parsedWork.sessions) {
        legacySessions.set(s.id, { session: s, key: v1Key });
      }
    }
  }

  const legacyOnlyNotes: Record<string, WorkspaceNote> = {};
  const conflictingNotes: LegacyNoteConflict[] = [];
  for (const [pid, { note, key }] of legacyNotes) {
    const cur = currentDoc.notes[pid];
    if (!cur) {
      legacyOnlyNotes[pid] = note;
    } else if (
      isV2Active &&
      noteV1Comparable(note) !== noteV1Comparable(cur)
    ) {
      conflictingNotes.push({
        id: pid,
        legacyNote: note,
        currentNote: cur,
        sourceKey: key,
      });
    }
  }

  const currentSessionsById = new Map(
    currentDoc.sessions.map((s) => [s.id, s]),
  );
  const legacyOnlySessions: WorkspaceSession[] = [];
  const conflictingSessions: LegacySessionConflict[] = [];
  for (const [sid, { session, key }] of legacySessions) {
    const cur = currentSessionsById.get(sid);
    if (!cur) {
      legacyOnlySessions.push(session);
    } else if (
      isV2Active &&
      sessionV1Comparable(session) !== sessionV1Comparable(cur)
    ) {
      conflictingSessions.push({
        id: sid,
        legacySession: session,
        currentSession: cur,
        sourceKey: key,
      });
    }
  }

  const hasDiff =
    Object.keys(legacyOnlyNotes).length > 0 ||
    legacyOnlySessions.length > 0 ||
    conflictingNotes.length > 0 ||
    conflictingSessions.length > 0 ||
    malformedKeys.length > 0;

  if (!hasDiff) return null;

  return {
    fingerprint: fp,
    sources,
    legacyOnlyNotes,
    legacyOnlySessions,
    conflictingNotes,
    conflictingSessions,
    malformedKeys,
  };
}

export function readGuestWorkspace(
  h: string,
  storage: Storage = localStorage,
): GuestReadResult {
  const v2Key = guestV2Key(h);
  const v1Key = guestV1Key(h);
  const planKey = guestLegacyPlanKey(h);

  const v2Raw = storage.getItem(v2Key);
  if (v2Raw !== null) {
    try {
      const parsed = workspaceV2.parse(JSON.parse(v2Raw));
      return {
        ok: true,
        doc: parsed,
        sourceKey: v2Key,
        raw: v2Raw,
        legacyDivergence: computeLegacyDivergence(h, parsed, v2Key, storage),
      };
    } catch {
      return {
        ok: false,
        error:
          "Unable to read guest data. Check site storage or back up the saved data before clearing it. No local data was changed.",
      };
    }
  }

  const v1Raw = storage.getItem(v1Key);
  if (v1Raw !== null) {
    const parsed = parseWorkspaceRaw(v1Raw);
    if (!parsed) {
      return {
        ok: false,
        error:
          "Unable to read guest data. Check site storage or back up the saved data before clearing it. No local data was changed.",
      };
    }
    return {
      ok: true,
      doc: parsed,
      sourceKey: v1Key,
      raw: v1Raw,
      legacyDivergence: computeLegacyDivergence(h, parsed, v1Key, storage),
    };
  }

  const planRaw = storage.getItem(planKey);
  if (planRaw !== null) {
    const parsed = parsePlanNotes(planRaw);
    if (!parsed) {
      return {
        ok: false,
        error:
          "Unable to read guest data. Check site storage or back up the saved data before clearing it. No local data was changed.",
      };
    }
    return {
      ok: true,
      doc: parsed,
      sourceKey: planKey,
      raw: planRaw,
      legacyDivergence: null,
    };
  }

  return {
    ok: true,
    doc: { notes: {}, sessions: [] },
    sourceKey: null,
    raw: null,
    legacyDivergence: null,
  };
}

export function dismissLegacyDivergence(
  h: string,
  fingerprint: string,
  storage: Storage = localStorage,
): void {
  writeMeta(h, { legacyBaseline: fingerprint }, storage);
}

/**
 * Adds only non-conflicting legacy-only notes and sessions to the current
 * workspace, keeping all existing entries intact and enforcing quotas and
 * single-active-session integrity.
 */
export function mergeNonConflictingLegacy(
  currentDoc: Workspace,
  divergence: LegacyDivergence,
): Workspace {
  const existingSessionIds = new Set(currentDoc.sessions.map((s) => s.id));
  const addedSessions = divergence.legacyOnlySessions.filter(
    (s) => !existingSessionIds.has(s.id),
  );
  const existingActive = currentDoc.sessions.filter(
    (s) => s.state === "Active",
  );
  const addedActive = addedSessions.filter((s) => s.state === "Active");
  if (
    addedActive.length > 0 &&
    existingActive.length + addedActive.length > 1
  ) {
    throw new ActiveSessionConflictError(
      "Cannot merge legacy sessions: both workspaces have different active sessions. Close the current active session first or keep the current workspace.",
      [...existingActive, ...addedActive].map((s) => s.id),
    );
  }
  const notes: Record<string, WorkspaceNote> = { ...currentDoc.notes };
  for (const [pid, n] of Object.entries(divergence.legacyOnlyNotes)) {
    if (!notes[pid]) notes[pid] = n;
  }
  const sessions = [...currentDoc.sessions, ...addedSessions];
  const noteCount = Object.keys(notes).length;
  if (noteCount > MAX_NOTES) {
    throw new MergeLimitError(
      `Cannot merge legacy notes: combined notes (${noteCount}) exceed the ${MAX_NOTES}-note limit.`,
    );
  }
  if (sessions.length > MAX_SESSIONS) {
    throw new MergeLimitError(
      `Cannot merge legacy sessions: combined sessions (${sessions.length}) exceed the ${MAX_SESSIONS}-session limit.`,
    );
  }
  const isV2 = documentSchemaVersion(currentDoc) === 2;
  const payload = {
    ...(isV2 ? { schemaVersion: 2 as const } : {}),
    notes,
    sessions,
    ...(currentDoc.settings ? { settings: currentDoc.settings } : {}),
  };
  const next = isV2 ? workspaceV2.parse(payload) : workspaceV1.parse(payload);
  assertSessionLifecycle(currentDoc, next);
  return next;
}

async function withGuestLock<T>(handle: string, fn: () => T): Promise<T> {
  const locks =
    typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request("cf-guest-work:" + handle.toLowerCase(), () => fn());
  }
  // A second tab can pass both snapshot checks before either tab writes.
  throw Error(
    "Guest changes were not saved. This browser lacks Web Locks for safe saving across tabs. Copy your draft before leaving or use a supported browser.",
  );
}

export async function writeGuestWorkspace(params: {
  handle: string;
  expectedDoc: Workspace;
  expectedRaw: string | null;
  expectedSourceKey: string | null;
  nextDoc: Workspace;
  externalChanged: boolean;
  updateLegacyBaseline?: string;
  storage?: Storage;
}): Promise<{
  doc: Workspace;
  sourceKey: string;
  raw: string;
  legacyDivergence: LegacyDivergence | null;
}> {
  const storage = params.storage ?? localStorage;
  const isV2 = documentSchemaVersion(params.nextDoc) === 2;
  const checked = isV2
    ? workspaceV2.safeParse(params.nextDoc)
    : workspaceV1.safeParse(params.nextDoc);
  if (!checked.success) {
    throw Error(
      "Cannot save this workspace. Check the limits of 150 sessions, 500 saved problems and 4,000 characters per note.",
    );
  }
  const nextDoc = checked.data;
  assertSessionLifecycle(params.expectedDoc, nextDoc);

  return withGuestLock(params.handle, () => {
    if (params.externalChanged) {
      throw Error(
        "Guest workspace changed in another tab. Reload before saving.",
      );
    }
    const v2Key = guestV2Key(params.handle);
    const v1Key = guestV1Key(params.handle);
    const planKey = guestLegacyPlanKey(params.handle);
    const v2Raw = storage.getItem(v2Key);
    const v1Raw = storage.getItem(v1Key);
    const planRaw = storage.getItem(planKey);

    if (params.expectedSourceKey === v2Key) {
      if (v2Raw !== params.expectedRaw) {
        throw Error(
          "Guest workspace changed in another tab. Reload before saving.",
        );
      }
    } else if (params.expectedSourceKey === v1Key) {
      if (v2Raw !== null) {
        throw Error(
          "Guest workspace was upgraded in another tab. Reload before saving.",
        );
      }
      if (v1Raw !== params.expectedRaw) {
        throw Error(
          "Guest workspace changed in another tab. Reload before saving.",
        );
      }
    } else if (params.expectedSourceKey === planKey) {
      if (v2Raw !== null || v1Raw !== null || planRaw !== params.expectedRaw) {
        throw Error(
          "Guest workspace changed in another tab. Reload before saving.",
        );
      }
    } else {
      if (v2Raw !== null || v1Raw !== null || planRaw !== null) {
        throw Error(
          "Guest workspace changed in another tab. Reload before saving.",
        );
      }
    }

    const targetKey = isV2 ? v2Key : v1Key;
    if (!isV2 && v2Raw !== null) {
      throw Error(
        "Guest workspace uses format V2 in another tab. Reload before saving.",
      );
    }

    const nextRaw = JSON.stringify(nextDoc);
    // Preserve original V1 storage keys untouched when upgrading to cf-work-v2:<h>
    if (isV2 && v2Raw === null) {
      writeMeta(
        params.handle,
        {
          legacyBaseline:
            params.updateLegacyBaseline ?? legacyFingerprint(v1Raw, planRaw),
        },
        storage,
      );
    } else if (params.updateLegacyBaseline !== undefined) {
      writeMeta(
        params.handle,
        { legacyBaseline: params.updateLegacyBaseline },
        storage,
      );
    }

    storage.setItem(targetKey, nextRaw);
    if (storage.getItem(targetKey) !== nextRaw) {
      throw Error(
        "Guest workspace changed concurrently in another tab. Reload before saving.",
      );
    }
    return {
      doc: nextDoc,
      sourceKey: targetKey,
      raw: nextRaw,
      legacyDivergence: computeLegacyDivergence(
        params.handle,
        nextDoc,
        targetKey,
        storage,
      ),
    };
  });
}

export type GuestImportPreview = {
  primaryDoc: Workspace | null;
  primaryKey: string | null;
  primarySchema: 1 | 2;
  legacyOnlyNotes: Record<string, WorkspaceNote>;
  legacyOnlySessions: WorkspaceSession[];
  legacySources: string[];
  malformedKeys: string[];
  hasAnyData: boolean;
};

/**
 * Inspects all local guest storage keys (`cf-work-v2:<h>`, `cf-work:<h>`,
 * `cf-plan:<h>`) for explicit account import without mutating originals.
 */
export function inspectGuestImport(
  h: string,
  storage: Storage = localStorage,
): GuestImportPreview {
  const v2Key = guestV2Key(h);
  const v1Key = guestV1Key(h);
  const planKey = guestLegacyPlanKey(h);

  const malformedKeys: string[] = [];
  let v2Doc: WorkspaceV2 | null = null;
  let v1Doc: Workspace | null = null;
  let planDoc: WorkspaceV1 | null = null;

  const v2Raw = storage.getItem(v2Key);
  if (v2Raw !== null) {
    try {
      v2Doc = workspaceV2.parse(JSON.parse(v2Raw));
    } catch {
      malformedKeys.push(v2Key);
    }
  }

  const v1Raw = storage.getItem(v1Key);
  if (v1Raw !== null) {
    v1Doc = parseWorkspaceRaw(v1Raw);
    if (!v1Doc) malformedKeys.push(v1Key);
  }

  const planRaw = storage.getItem(planKey);
  if (planRaw !== null) {
    planDoc = parsePlanNotes(planRaw);
    if (!planDoc) malformedKeys.push(planKey);
  }

  let primaryDoc: Workspace | null = null;
  let primaryKey: string | null = null;
  const legacyList: Array<{ key: string; doc: Workspace }> = [];

  if (v2Doc) {
    primaryDoc = v2Doc;
    primaryKey = v2Key;
    if (v1Doc) legacyList.push({ key: v1Key, doc: v1Doc });
    if (planDoc) legacyList.push({ key: planKey, doc: planDoc });
  } else if (v1Doc) {
    primaryDoc = v1Doc;
    primaryKey = v1Key;
    if (planDoc) legacyList.push({ key: planKey, doc: planDoc });
  } else if (planDoc) {
    primaryDoc = planDoc;
    primaryKey = planKey;
  }

  const legacyOnlyNotes: Record<string, WorkspaceNote> = {};
  const legacyOnlySessions: WorkspaceSession[] = [];
  const legacySourcesSet = new Set<string>();

  if (primaryDoc) {
    const primarySessionIds = new Set(primaryDoc.sessions.map((s) => s.id));
    const seenLegacySessionIds = new Set<string>();
    for (const entry of legacyList) {
      for (const [pid, n] of Object.entries(entry.doc.notes)) {
        if (!primaryDoc.notes[pid] && !legacyOnlyNotes[pid]) {
          legacyOnlyNotes[pid] = n;
          legacySourcesSet.add(entry.key);
        }
      }
      for (const s of entry.doc.sessions) {
        if (!primarySessionIds.has(s.id) && !seenLegacySessionIds.has(s.id)) {
          seenLegacySessionIds.add(s.id);
          legacyOnlySessions.push(s);
          legacySourcesSet.add(entry.key);
        }
      }
    }
  }

  const hasPrimaryData =
    !!primaryDoc &&
    (Object.keys(primaryDoc.notes).length > 0 ||
      primaryDoc.sessions.length > 0);
  const hasLegacyOnly =
    Object.keys(legacyOnlyNotes).length > 0 || legacyOnlySessions.length > 0;

  return {
    primaryDoc,
    primaryKey,
    primarySchema: primaryDoc ? documentSchemaVersion(primaryDoc) : 1,
    legacyOnlyNotes,
    legacyOnlySessions,
    legacySources: [...legacySourcesSet],
    malformedKeys,
    hasAnyData: hasPrimaryData || hasLegacyOnly,
  };
}

/**
 * Combines the primary guest document with missing legacy-only records
 * (newer local key wins conflicts over older local key) while checking quotas
 * and single-active-session integrity before sending to the cloud merge.
 */
export function buildGuestImportDocument(
  preview: GuestImportPreview,
  includeLegacyOnly: boolean,
): Workspace {
  if (!preview.primaryDoc) {
    throw Error("No valid local guest data is available to import.");
  }
  if (
    !includeLegacyOnly ||
    (Object.keys(preview.legacyOnlyNotes).length === 0 &&
      preview.legacyOnlySessions.length === 0)
  ) {
    return preview.primaryDoc;
  }

  const primary = preview.primaryDoc;
  const primaryActive = primary.sessions.filter((s) => s.state === "Active");
  const legacyActive = preview.legacyOnlySessions.filter(
    (s) => s.state === "Active",
  );
  if (
    legacyActive.length > 0 &&
    primaryActive.length + legacyActive.length > 1
  ) {
    throw new ActiveSessionConflictError(
      "Local guest storage has multiple active sessions across V2 and legacy keys. Uncheck legacy-only records or close an active session before importing.",
      [...primaryActive, ...legacyActive].map((s) => s.id),
    );
  }

  const notes: Record<string, WorkspaceNote> = {
    ...preview.legacyOnlyNotes,
    ...primary.notes,
  };
  const sessions: WorkspaceSession[] = [
    ...primary.sessions,
    ...preview.legacyOnlySessions,
  ];
  const noteCount = Object.keys(notes).length;
  if (noteCount > MAX_NOTES) {
    throw new MergeLimitError(
      `Cannot combine local guest keys: combined notes (${noteCount}) exceed the ${MAX_NOTES}-note limit.`,
    );
  }
  if (sessions.length > MAX_SESSIONS) {
    throw new MergeLimitError(
      `Cannot combine local guest keys: combined sessions (${sessions.length}) exceed the ${MAX_SESSIONS}-session limit.`,
    );
  }

  const useV2 =
    documentSchemaVersion(primary) === 2 ||
    Object.values(preview.legacyOnlyNotes).some((n) => "kind" in n) ||
    preview.legacyOnlySessions.some((s) => "wrappedUpAt" in s);
  const payload = {
    ...(useV2 ? { schemaVersion: 2 as const } : {}),
    notes,
    sessions,
    ...(primary.settings ? { settings: primary.settings } : {}),
  };
  return useV2 ? workspaceV2.parse(payload) : workspaceV1.parse(payload);
}
