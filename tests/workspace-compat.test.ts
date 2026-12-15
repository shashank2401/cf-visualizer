import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { app } from "../server/api.ts";
import { sql } from "../server/db.ts";
import { testProvider } from "./provider.ts";
import {
  MAX_NOTES,
  MAX_SESSIONS,
  MergeLimitError,
  classifyAssignment,
  documentSchemaVersion,
  isAssignmentCompleted,
  mergeGuest,
  normalizeNote,
  upgradeToV2,
  v2WritesEnabled,
  workspace,
  workspaceV1,
  workspaceV2,
  type WorkspaceV1,
  type WorkspaceV2,
} from "../server/workspace.ts";

const sampleProblem = {
  contestId: 1900,
  index: "C",
  name: "Anji's Binary Tree",
  rating: 1300,
  tags: ["dfs and similar", "dp", "trees"],
};

const LEGACY_SESSION_ID = "00000000-0000-4000-8000-000000000001";
const V2_SESSION_ID = "00000000-0000-4000-8000-000000000002";

const sampleV1: WorkspaceV1 = {
  notes: {
    "1900/C": {
      p: sampleProblem,
      note: "Check leaf base case before DFS",
      mistake: "Edge case",
      assisted: false,
      stage: 1,
      due: 1700086400000,
      reviews: [{ at: 1700000000000, ok: true }],
    },
    "1901/A": {
      p: { ...sampleProblem, contestId: 1901, index: "A", name: "Line Trip" },
      note: "Saved earlier",
      mistake: "Unclassified",
      assisted: false,
      stage: 0,
      due: 0,
    },
  },
  sessions: [
    {
      id: LEGACY_SESSION_ID,
      state: "Completed",
      created: 1700000000000,
      started: 1700000100000,
      ended: 1700003600000,
      settings: {
        mode: "Balanced",
        min: 1100,
        max: 1600,
        target: 1400,
        count: 3,
        minutes: 90,
        topic: "",
        fresh: true,
      },
      items: [
        {
          p: sampleProblem,
          role: "Balanced mix",
          done: 1700001000000,
          method: "Manual",
          feedback: "Right",
        },
        {
          p: { ...sampleProblem, contestId: 1900, index: "B", name: "B" },
          role: "Balanced mix",
          done: 1700002000000,
          method: "Public AC",
        },
        {
          p: { ...sampleProblem, contestId: 1900, index: "D", name: "D" },
          role: "Balanced mix",
          done: 1700003000000,
          method: "Editorial",
          feedback: "Hard",
        },
      ],
    },
  ],
};

const sampleV2: WorkspaceV2 = {
  schemaVersion: 2,
  notes: {
    "1900/C": {
      p: sampleProblem,
      note: "Tree DP transition",
      mistake: "Incorrect algorithm",
      assisted: true,
      stage: 1,
      due: 1700200000000,
      kind: "revision",
      state: "active",
      ease: 1.9,
      intervalDays: 2,
      lapses: 0,
      everCompleted: true,
      createdAt: 1700000000000,
      mistakeAt: 1700000000000,
      sourceEventId: "evt-1",
      reviews: [
        { id: "rev-1", at: 1700050000000, ok: true, grade: "good", assisted: false },
      ],
    },
    "1902/B": {
      p: { ...sampleProblem, contestId: 1902, index: "B", name: "Saved Bookmark" },
      note: "",
      mistake: "Unclassified",
      assisted: false,
      stage: 0,
      due: 0,
      kind: "bookmark",
      state: "active",
      createdAt: 1700000000000,
    },
  },
  sessions: [
    {
      id: V2_SESSION_ID,
      state: "Completed",
      created: 1700000000000,
      started: 1700000100000,
      ended: 1700003600000,
      wrappedUpAt: 1700003600000,
      settings: {
        mode: "Weak topics",
        min: 1100,
        max: 1600,
        target: 1400,
        count: 2,
        minutes: 60,
        topic: "dp",
        fresh: true,
      },
      items: [
        {
          p: sampleProblem,
          role: "Relative weakness",
          eventId: "evt-1",
          outcome: "solved_editorial",
          done: 1700001000000,
          method: "Editorial",
          recordedAt: 1700001000000,
          feedback: "Hard",
          mistake: "DP state / transition",
          solveMinutes: 35,
          reflection: "Missed left-child cost rule",
        },
        {
          p: { ...sampleProblem, contestId: 1903, index: "D", name: "Stuck one" },
          role: "Stretch",
          eventId: "evt-2",
          outcome: "attempted_stuck",
          recordedAt: 1700002500000,
          feedback: "Hard",
          mistake: "Missed invariant / observation",
        },
      ],
    },
  ],
};

describe("M5A dual-version workspace schema and normalization", () => {
  it("parses both V1 and V2 documents strictly and detects schemaVersion cleanly", () => {
    const parsedV1 = workspace.parse(sampleV1);
    const parsedV2 = workspace.parse(sampleV2);
    expect(documentSchemaVersion(parsedV1)).toBe(1);
    expect(documentSchemaVersion(parsedV2)).toBe(2);

    // Strict rollback boundary check: an older V1-only reader rejects V2 documents
    // (confirming that rolling back to a strict V1-only server after V2 writes is unsafe).
    expect(workspaceV1.safeParse(sampleV2).success).toBe(false);
    // Strict V1 rejects unknown V2 fields without schemaVersion: 2
    expect(
      workspace.safeParse({
        notes: {
          "1900/C": { ...sampleV1.notes["1900/C"], kind: "bookmark" },
        },
        sessions: [],
      }).success,
    ).toBe(false);
    // Strict V2 rejects unknown arbitrary keys
    expect(
      workspaceV2.safeParse({
        ...sampleV2,
        unexpectedField: true,
      }).success,
    ).toBe(false);
  });

  it("preserves legacy unknown assistance and legacy note semantics without mutating originals", () => {
    const frozen = JSON.stringify(sampleV1);
    const [manualItem, publicAcItem, editorialItem] = sampleV1.sessions[0].items;

    // Never infer independent solving from legacy Manual or Public AC
    expect(classifyAssignment(manualItem)).toBe("unknown_completed");
    expect(classifyAssignment(publicAcItem)).toBe("unknown_completed");
    expect(classifyAssignment(editorialItem)).toBe("editorial");
    expect(isAssignmentCompleted(manualItem)).toBe(true);
    expect(isAssignmentCompleted(publicAcItem)).toBe(true);
    expect(isAssignmentCompleted(editorialItem)).toBe(true);

    // V2 explicit outcomes map cleanly
    expect(classifyAssignment(sampleV2.sessions[0].items[0])).toBe("editorial");
    expect(classifyAssignment(sampleV2.sessions[0].items[1])).toBe("stuck");
    expect(isAssignmentCompleted(sampleV2.sessions[0].items[1])).toBe(false);

    // Legacy notes without kind stay "legacy" rather than being reclassified as bookmarks
    const normLegacyReviewed = normalizeNote(sampleV1.notes["1900/C"]);
    expect(normLegacyReviewed.kind).toBe("legacy");
    expect(normLegacyReviewed.everCompleted).toBe(true);

    const normLegacyFresh = normalizeNote(sampleV1.notes["1901/A"]);
    expect(normLegacyFresh.kind).toBe("legacy");
    expect(normLegacyFresh.everCompleted).toBe(false);

    const normBookmark = normalizeNote(sampleV2.notes["1902/B"]);
    expect(normBookmark.kind).toBe("bookmark");
    expect(normBookmark.everCompleted).toBe(false);

    // Original V1 document was never mutated
    expect(JSON.stringify(sampleV1)).toBe(frozen);
  });

  it("supports mixed-version mergeGuest with cloud-wins conflict resolution and atomic quota rejection", () => {
    // V1 + V1 stays V1
    const v1PlusV1 = mergeGuest(sampleV1, {
      notes: {
        "1900/C": { ...sampleV1.notes["1900/C"], note: "guest overwrite attempt" },
        "1905/A": {
          p: { ...sampleProblem, contestId: 1905, index: "A" },
          note: "guest-only",
          mistake: "Other",
          assisted: false,
          stage: 0,
          due: 0,
        },
      },
      sessions: [],
    });
    expect(documentSchemaVersion(v1PlusV1)).toBe(1);
    expect(v1PlusV1.notes["1900/C"].note).toBe("Check leaf base case before DFS");
    expect(v1PlusV1.notes["1905/A"].note).toBe("guest-only");

    // V2 cloud + V1 guest preserves V2 schema and V2 fields on conflict
    const v2PlusV1 = mergeGuest(sampleV2, sampleV1);
    expect(documentSchemaVersion(v2PlusV1)).toBe(2);
    expect(v2PlusV1.notes["1900/C"].note).toBe("Tree DP transition");
    expect(normalizeNote(v2PlusV1.notes["1900/C"]).kind).toBe("revision");
    expect(v2PlusV1.notes["1901/A"]).toBeDefined();
    expect(v2PlusV1.sessions.map((s) => s.id)).toEqual([
      V2_SESSION_ID,
      LEGACY_SESSION_ID,
    ]);

    // V1 cloud + V2 guest upgrades merged output to V2 while keeping cloud-wins
    const v1PlusV2 = mergeGuest(sampleV1, sampleV2);
    expect(documentSchemaVersion(v1PlusV2)).toBe(2);
    expect(v1PlusV2.notes["1900/C"].note).toBe("Check leaf base case before DFS");
    expect(v1PlusV2.notes["1902/B"]).toBeDefined();

    // Atomic quota rejection on combined notes > MAX_NOTES
    const manyNotesExisting: WorkspaceV1 = { notes: {}, sessions: [] };
    const manyNotesIncoming: WorkspaceV1 = { notes: {}, sessions: [] };
    for (let i = 0; i < MAX_NOTES; i++) {
      manyNotesExisting.notes[`${1000 + i}/A`] = {
        p: { ...sampleProblem, contestId: 1000 + i, index: "A" },
        note: "",
        mistake: "",
        assisted: false,
        stage: 0,
        due: 0,
      };
    }
    manyNotesIncoming.notes["9999/Z"] = {
      p: { ...sampleProblem, contestId: 9999, index: "Z" },
      note: "",
      mistake: "",
      assisted: false,
      stage: 0,
      due: 0,
    };
    expect(() => mergeGuest(manyNotesExisting, manyNotesIncoming)).toThrow(
      MergeLimitError,
    );

    // Atomic quota rejection on combined sessions > MAX_SESSIONS
    const manySessions: WorkspaceV1 = { notes: {}, sessions: [] };
    for (let i = 0; i < MAX_SESSIONS; i++) {
      manySessions.sessions.push({
        ...sampleV1.sessions[0],
        id: randomUUID(),
      });
    }
    expect(() =>
      mergeGuest(manySessions, {
        notes: {},
        sessions: [{ ...sampleV1.sessions[0], id: randomUUID() }],
      }),
    ).toThrow(MergeLimitError);
  });

  it("enforces fail-safe WORKSPACE_V2_WRITES parsing (RV-04)", () => {
    expect(v2WritesEnabled({})).toBe(false);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "0" })).toBe(false);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: " 0 " })).toBe(false);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "1" })).toBe(true);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: " 1 " })).toBe(true);
    for (const invalid of ["", "   ", "false", "FALSE", "true", "off", "no", "yes", "2"]) {
      expect(() =>
        v2WritesEnabled({ WORKSPACE_V2_WRITES: invalid }),
      ).toThrow(/Invalid WORKSPACE_V2_WRITES/);
    }
  });

  it("rejects distinct active sessions on mixed V1/V2 mergeGuest while allowing same-ID cloud wins (RV-05)", () => {
    const activeCloudId = "00000000-0000-4000-8000-000000000101";
    const activeGuestId = "00000000-0000-4000-8000-000000000202";
    const cloudV1Active: WorkspaceV1 = {
      notes: {},
      sessions: [
        {
          ...sampleV1.sessions[0],
          id: activeCloudId,
          state: "Active",
          ended: undefined,
        },
      ],
    };
    const guestV2DistinctActive: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {},
      sessions: [
        {
          ...sampleV2.sessions[0],
          id: activeGuestId,
          state: "Active",
          ended: undefined,
          wrappedUpAt: undefined,
        },
      ],
    };
    // Distinct active session UUIDs must be rejected before committing
    expect(() => mergeGuest(cloudV1Active, guestV2DistinctActive)).toThrow(
      /different active sessions/,
    );
    expect(() => mergeGuest(guestV2DistinctActive, cloudV1Active)).toThrow(
      /different active sessions/,
    );

    // Same active session UUID: cloud wins, only one active session survives
    const guestSameId: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {},
      sessions: [
        {
          ...sampleV2.sessions[0],
          id: activeCloudId,
          state: "Active",
          ended: undefined,
          wrappedUpAt: undefined,
        },
      ],
    };
    const mergedSame = mergeGuest(cloudV1Active, guestSameId);
    expect(mergedSame.sessions).toHaveLength(1);
    expect(mergedSame.sessions[0].id).toBe(activeCloudId);
    expect(mergedSame.sessions[0].settings.mode).toBe("Balanced");
  });

  it("upgradeToV2 wraps a V1 document into schemaVersion 2 without data loss", () => {
    const upgraded = upgradeToV2(sampleV1);
    expect(upgraded.schemaVersion).toBe(2);
    expect(upgraded.sessions).toHaveLength(1);
    expect(Object.keys(upgraded.notes)).toEqual(["1900/C", "1901/A"]);
  });
});

describe("M5A database compatibility, staged activation gate, and V1-writer fencing", () => {
  it("enforces Stage 1 dual-reader gate, fail-safe unset default, Stage 2 fencing, RV-05 lifecycle, and export integrity", async () => {
    await sql`create schema if not exists cf_test`;
    await sql.file("server/002-private.sql");
    await sql.file("server/008-training-identity.sql");

    const { config, authorize } = await testProvider();
    const api = await app(false, config);
    const prevGate = process.env.WORKSPACE_V2_WRITES;

    async function login(sub: string) {
      const auth = await api.inject("/api/auth/google");
      const callback = authorize(String(auth.headers.location), sub);
      const flow = auth.cookies.find((c) => c.name === "flow")!.value;
      const res = await api.inject({ url: callback, cookies: { flow } });
      return res.cookies.find((c) => c.name === "cfi")!.value;
    }

    const userId = randomUUID();
    const cookie = await login(userId);
    const put = (
      csrf: string,
      trainingVersion: number | undefined,
      payload: object,
      url = "/api/private/workspace/tourist",
    ) =>
      api.inject({
        url,
        method: "PUT",
        payload,
        cookies: { cfi: cookie },
        headers: {
          origin: "http://localhost:3001",
          "x-csrf": csrf,
          ...(trainingVersion !== undefined
            ? { "x-training-version": String(trainingVersion) }
            : {}),
        },
      });

    try {
      // Confirm training handle explicitly (M4 invariant)
      const s0 = await api.inject({
        url: "/api/auth/session",
        cookies: { cfi: cookie },
      });
      const csrf = s0.json().user.csrf as string;
      const pick = await put(
        csrf,
        undefined,
        { handle: "tourist", version: 0 },
        "/api/private/training-handle",
      );
      expect(pick.statusCode).toBe(200);
      const trainingVersion = pick.json().trainingVersion as number;

      // RV-04: Unset WORKSPACE_V2_WRITES defaults safely to Stage 1 (writerVersion: 1)
      delete process.env.WORKSPACE_V2_WRITES;
      const sessUnset = (
        await api.inject({ url: "/api/auth/session", cookies: { cfi: cookie } })
      ).json();
      expect(sessUnset.workspaceSchema).toEqual({
        readerVersion: 2,
        writerVersion: 1,
      });
      const blockedUnsetV2 = await put(csrf, trainingVersion, {
        version: 0,
        document: sampleV2,
      });
      expect(blockedUnsetV2.statusCode).toBe(409);

      // Stage 1: explicit WORKSPACE_V2_WRITES=0
      process.env.WORKSPACE_V2_WRITES = "0";
      const sessStage1 = (
        await api.inject({ url: "/api/auth/session", cookies: { cfi: cookie } })
      ).json();
      expect(sessStage1.workspaceSchema).toEqual({
        readerVersion: 2,
        writerVersion: 1,
      });

      // V1 write succeeds in Stage 1.
      // Reproduce the production V1 client's prepend-and-slice at capacity.
      const full = structuredClone(sampleV1);
      const reviews = Array.from({ length: 500 }, (_, i) => ({
        at: 1700000000000 - i, ok: true,
      }));
      full.notes["1901/A"].reviews = reviews;
      const saveV1 = await put(csrf, trainingVersion, {
        version: 0,
        document: full,
      });
      expect(saveV1.statusCode).toBe(200);
      expect(saveV1.json()).toMatchObject({
        version: 1,
        schemaVersion: 1,
        writerVersion: 1,
      });

      const rotated = structuredClone(full);
      rotated.notes["1901/A"].reviews = [
        { at: 1700000000001, ok: false }, ...reviews,
      ].slice(0, 500);
      const legacySave = await put(csrf, undefined, {
        version: 1,
        document: rotated,
      });
      expect(legacySave.statusCode).toBe(422);
      const unchanged = await api.inject({
        url: "/api/private/workspace/tourist", cookies: { cfi: cookie },
      });
      expect(unchanged.json()).toMatchObject({ version: 1, document: full });

      // V2 write is rejected cleanly in Stage 1 (409)
      const blockedV2 = await put(csrf, trainingVersion, {
        version: 1,
        document: sampleV2,
      });
      expect(blockedV2.statusCode).toBe(409);

      // Stage 2: explicit WORKSPACE_V2_WRITES=1
      process.env.WORKSPACE_V2_WRITES = "1";
      const sessStage2 = (
        await api.inject({ url: "/api/auth/session", cookies: { cfi: cookie } })
      ).json();
      expect(sessStage2.workspaceSchema).toEqual({
        readerVersion: 2,
        writerVersion: 2,
      });

      // Upgrade V1 workspace to V2
      const saveV2 = await put(csrf, trainingVersion, {
        version: 1,
        document: sampleV2,
      });
      expect(saveV2.statusCode).toBe(200);
      expect(saveV2.json()).toMatchObject({
        version: 2,
        schemaVersion: 2,
        writerVersion: 2,
      });

      // Old V1 client attempting to overwrite a V2 workspace is fenced with 409
      const fencedOldClient = await put(csrf, trainingVersion, {
        version: 2,
        document: sampleV1,
      });
      expect(fencedOldClient.statusCode).toBe(409);

      // Optimistic concurrency conflict still returns 409
      const staleVersion = await put(csrf, trainingVersion, {
        version: 1,
        document: sampleV2,
      });
      expect(staleVersion.statusCode).toBe(409);

      // Stale x-training-version still returns 409
      const staleSelection = await put(csrf, trainingVersion + 99, {
        version: 2,
        document: sampleV2,
      });
      expect(staleSelection.statusCode).toBe(409);

      // RV-05: Attempting to reopen a Completed session via PUT returns 409
      const reopenCompleted = await put(csrf, trainingVersion, {
        version: 2,
        document: {
          ...sampleV2,
          sessions: [
            {
              ...sampleV2.sessions[0],
              state: "Active",
              ended: undefined,
            },
          ],
        },
      });
      expect(reopenCompleted.statusCode).toBe(409);

      // Mixed-version guest import (V1 guest into V2 cloud) preserves V2 schema and cloud-wins
      const imported = await put(csrf, trainingVersion, {
        version: 2,
        document: sampleV1,
        importGuest: true,
      });
      expect(imported.statusCode).toBe(200);
      expect(imported.json().schemaVersion).toBe(2);
      expect(imported.json().version).toBe(3);
      expect(imported.json().document.notes["1900/C"].kind).toBe("revision");
      expect(imported.json().document.notes["1901/A"]).toBeDefined();

      // RV-05: Direct PUT with 2 active sessions is rejected (409)
      const activeA = {
        ...sampleV2.sessions[0],
        id: randomUUID(),
        state: "Active" as const,
        ended: undefined,
        wrappedUpAt: undefined,
      };
      const activeB = {
        ...sampleV2.sessions[0],
        id: randomUUID(),
        state: "Active" as const,
        ended: undefined,
        wrappedUpAt: undefined,
      };
      const twoActivePut = await put(csrf, trainingVersion, {
        version: 3,
        document: {
          ...imported.json().document,
          sessions: [activeA, activeB, ...imported.json().document.sessions],
        },
      });
      expect(twoActivePut.statusCode).toBe(409);

      // Save one active session cleanly, then reject guest import with a distinct active session
      const oneActivePut = await put(csrf, trainingVersion, {
        version: 3,
        document: {
          ...imported.json().document,
          sessions: [activeA, ...imported.json().document.sessions],
        },
      });
      expect(oneActivePut.statusCode).toBe(200);
      const conflictImport = await put(csrf, trainingVersion, {
        version: 4,
        document: {
          notes: {},
          sessions: [
            {
              ...sampleV1.sessions[0],
              id: activeB.id,
              state: "Active",
              ended: undefined,
            },
          ],
        },
        importGuest: true,
      });
      expect(conflictImport.statusCode).toBe(409);

      // GET workspace returns V2 document with accurate schemaVersion and writerVersion
      const loaded = await api.inject({
        url: "/api/private/workspace/tourist",
        cookies: { cfi: cookie },
        headers: { "x-training-version": String(trainingVersion) },
      });
      expect(loaded.statusCode).toBe(200);
      expect(loaded.json()).toMatchObject({
        version: 4,
        schemaVersion: 2,
        writerVersion: 2,
      });
      expect(loaded.json().document.notes["1902/B"].kind).toBe("bookmark");

      // Export includes full V2 document cleanly
      const exported = await api.inject({
        url: "/api/private/export",
        cookies: { cfi: cookie },
      });
      expect(exported.statusCode).toBe(200);
      const exportBody = exported.json();
      expect(exportBody.workspaces[0].data.schemaVersion).toBe(2);
      expect(exportBody.workspaces[0].data.notes["1900/C"].sourceEventId).toBe(
        "evt-1",
      );

      // Even if Stage 1 gate is toggled back off after a V2 workspace exists,
      // reading and updating that existing V2 workspace still works cleanly (dual reader!).
      process.env.WORKSPACE_V2_WRITES = "0";
      const readUnderGateOff = await api.inject({
        url: "/api/private/workspace/tourist",
        cookies: { cfi: cookie },
        headers: { "x-training-version": String(trainingVersion) },
      });
      expect(readUnderGateOff.statusCode).toBe(200);
      expect(readUnderGateOff.json().schemaVersion).toBe(2);
      expect(readUnderGateOff.json().writerVersion).toBe(1);

      // Existing V2 workspace can still receive V2 updates while upgrades are off
      const existingV2Update = await put(csrf, trainingVersion, {
        version: 4,
        document: {
          ...readUnderGateOff.json().document,
          sessions: readUnderGateOff
            .json()
            .document.sessions.map((s: { id: string; state: string }) =>
              s.id === activeA.id
                ? { ...s, state: "Abandoned", ended: Date.now() }
                : s,
            ),
        },
      });
      expect(existingV2Update.statusCode).toBe(200);
      expect(existingV2Update.json().schemaVersion).toBe(2);
      expect(existingV2Update.json().writerVersion).toBe(1);
    } finally {
      if (prevGate === undefined) delete process.env.WORKSPACE_V2_WRITES;
      else process.env.WORKSPACE_V2_WRITES = prevGate;
      await api.close();
    }
  });

  it("keeps historically ambiguous 2-active-session documents readable and allows corrective closes (RV-05)", async () => {
    await sql`create schema if not exists cf_test`;
    await sql.file("server/002-private.sql");
    await sql.file("server/008-training-identity.sql");

    const { config, authorize } = await testProvider();
    const api = await app(false, config);
    const prevGate = process.env.WORKSPACE_V2_WRITES;
    process.env.WORKSPACE_V2_WRITES = "1";

    try {
      const auth = await api.inject("/api/auth/google");
      const callback = authorize(String(auth.headers.location), randomUUID());
      const flow = auth.cookies.find((c) => c.name === "flow")!.value;
      const loginRes = await api.inject({ url: callback, cookies: { flow } });
      const cookie = loginRes.cookies.find((c) => c.name === "cfi")!.value;
      const sess = (
        await api.inject({ url: "/api/auth/session", cookies: { cfi: cookie } })
      ).json();
      const csrf = sess.user.csrf as string;
      const pick = await api.inject({
        url: "/api/private/training-handle",
        method: "PUT",
        payload: { handle: "ambiguous", version: 0 },
        cookies: { cfi: cookie },
        headers: { origin: "http://localhost:3001", "x-csrf": csrf },
      });
      const trainingVersion = pick.json().trainingVersion as number;

      // Seed a historically ambiguous document with 2 Active sessions directly in PostgreSQL
      const [acct] =
        await sql`select id from accounts where training_handle='ambiguous' order by created desc limit 1`;
      const sA = {
        ...sampleV2.sessions[0],
        id: randomUUID(),
        state: "Active" as const,
        ended: undefined,
        wrappedUpAt: undefined,
      };
      const sB = {
        ...sampleV2.sessions[0],
        id: randomUUID(),
        state: "Active" as const,
        ended: undefined,
        wrappedUpAt: undefined,
      };
      const ambiguousDoc: WorkspaceV2 = {
        schemaVersion: 2,
        notes: {},
        sessions: [sA, sB],
      };
      await sql`insert into workspaces(account,handle,version,document) values(${acct.id},'ambiguous',1,${sql.json(ambiguousDoc)})`;

      // Historically ambiguous document stays readable
      const got = await api.inject({
        url: "/api/private/workspace/ambiguous",
        cookies: { cfi: cookie },
        headers: { "x-training-version": String(trainingVersion) },
      });
      expect(got.statusCode).toBe(200);
      expect(
        got.json().document.sessions.filter((s: { state: string }) => s.state === "Active"),
      ).toHaveLength(2);

      // Adding a 3rd active session is rejected with 409
      const sC = { ...sA, id: randomUUID() };
      const addThird = await api.inject({
        url: "/api/private/workspace/ambiguous",
        method: "PUT",
        payload: {
          version: 1,
          document: { ...ambiguousDoc, sessions: [sA, sB, sC] },
        },
        cookies: { cfi: cookie },
        headers: {
          origin: "http://localhost:3001",
          "x-csrf": csrf,
          "x-training-version": String(trainingVersion),
        },
      });
      expect(addThird.statusCode).toBe(409);

      // Corrective operation closing one active session succeeds (200)
      const fixOne = await api.inject({
        url: "/api/private/workspace/ambiguous",
        method: "PUT",
        payload: {
          version: 1,
          document: {
            ...ambiguousDoc,
            sessions: [
              sA,
              { ...sB, state: "Abandoned", ended: Date.now() },
            ],
          },
        },
        cookies: { cfi: cookie },
        headers: {
          origin: "http://localhost:3001",
          "x-csrf": csrf,
          "x-training-version": String(trainingVersion),
        },
      });
      expect(fixOne.statusCode).toBe(200);
      expect(fixOne.json().version).toBe(2);
      expect(
        fixOne.json().document.sessions.filter((s: { state: string }) => s.state === "Active"),
      ).toHaveLength(1);
    } finally {
      if (prevGate === undefined) delete process.env.WORKSPACE_V2_WRITES;
      else process.env.WORKSPACE_V2_WRITES = prevGate;
      await api.close();
    }
  });
});
