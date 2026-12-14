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

  it("parses WORKSPACE_V2_WRITES activation gate cleanly", () => {
    expect(v2WritesEnabled({})).toBe(true);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "1" })).toBe(true);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "0" })).toBe(false);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "false" })).toBe(false);
    expect(v2WritesEnabled({ WORKSPACE_V2_WRITES: "FALSE" })).toBe(false);
  });

  it("upgradeToV2 wraps a V1 document into schemaVersion 2 without data loss", () => {
    const upgraded = upgradeToV2(sampleV1);
    expect(upgraded.schemaVersion).toBe(2);
    expect(upgraded.sessions).toHaveLength(1);
    expect(Object.keys(upgraded.notes)).toEqual(["1900/C", "1901/A"]);
  });
});

describe("M5A database compatibility, staged activation gate, and V1-writer fencing", () => {
  it("enforces Stage 1 dual-reader gate, Stage 2 V1-writer fencing, concurrency, and export integrity", async () => {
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

      // Stage 1: dual-reader enabled, V2 writes disabled
      process.env.WORKSPACE_V2_WRITES = "0";
      const sessStage1 = (
        await api.inject({ url: "/api/auth/session", cookies: { cfi: cookie } })
      ).json();
      expect(sessStage1.workspaceSchema).toEqual({
        readerVersion: 2,
        writerVersion: 1,
      });

      // V1 write succeeds in Stage 1
      const saveV1 = await put(csrf, trainingVersion, {
        version: 0,
        document: sampleV1,
      });
      expect(saveV1.statusCode).toBe(200);
      expect(saveV1.json()).toMatchObject({
        version: 1,
        schemaVersion: 1,
        writerVersion: 1,
      });

      // V2 write is rejected cleanly in Stage 1 (409)
      const blockedV2 = await put(csrf, trainingVersion, {
        version: 1,
        document: sampleV2,
      });
      expect(blockedV2.statusCode).toBe(409);

      // Stage 2: enable V2 writes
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

      // GET workspace returns V2 document with accurate schemaVersion and writerVersion
      const loaded = await api.inject({
        url: "/api/private/workspace/tourist",
        cookies: { cfi: cookie },
        headers: { "x-training-version": String(trainingVersion) },
      });
      expect(loaded.statusCode).toBe(200);
      expect(loaded.json()).toMatchObject({
        version: 3,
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
      // reading that V2 workspace still works cleanly (dual reader!).
      process.env.WORKSPACE_V2_WRITES = "0";
      const readUnderGateOff = await api.inject({
        url: "/api/private/workspace/tourist",
        cookies: { cfi: cookie },
        headers: { "x-training-version": String(trainingVersion) },
      });
      expect(readUnderGateOff.statusCode).toBe(200);
      expect(readUnderGateOff.json().schemaVersion).toBe(2);
      expect(readUnderGateOff.json().writerVersion).toBe(1);
    } finally {
      if (prevGate === undefined) delete process.env.WORKSPACE_V2_WRITES;
      else process.env.WORKSPACE_V2_WRITES = prevGate;
      await api.close();
    }
  });
});
