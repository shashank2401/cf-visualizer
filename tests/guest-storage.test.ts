import { describe, it, expect } from "vitest";
import {
  buildGuestImportDocument,
  guestLegacyPlanKey,
  guestV1Key,
  guestV2Key,
  inspectGuestImport,
  listLocalGuestHandles,
  mergeNonConflictingLegacy,
  readGuestWorkspace,
} from "../src/guestStorage.ts";
import {
  ActiveSessionConflictError,
  MAX_NOTES,
  MergeLimitError,
  documentSchemaVersion,
  type WorkspaceV1,
  type WorkspaceV2,
} from "../server/workspace.ts";

function makeMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const mkNote = (contestId: number, index: string, note: string) => ({
  p: {
    contestId,
    index,
    name: `Problem ${contestId}${index}`,
    rating: 1400,
    tags: ["dp"],
  },
  note,
  mistake: "Edge case",
  assisted: false,
  stage: 1,
  due: 1700000000000,
});

describe("RV-07 multi-key guest storage inspection and reconciliation", () => {
  it("combines disjoint cf-work and cf-plan keys without mutating originals", () => {
    const workRaw = JSON.stringify({
      notes: { "1/B": mkNote(1, "B", "From cf-work") },
      sessions: [],
    } satisfies WorkspaceV1);
    const planRaw = JSON.stringify({
      "1/C": mkNote(1, "C", "From cf-plan"),
    });
    const storage = makeMemoryStorage({
      [guestV1Key("sample")]: workRaw,
      [guestLegacyPlanKey("sample")]: planRaw,
    });

    expect(listLocalGuestHandles(storage)).toEqual(["sample"]);

    const preview = inspectGuestImport("sample", storage);
    expect(preview.hasAnyData).toBe(true);
    expect(preview.primaryKey).toBe("cf-work:sample");
    expect(preview.primarySchema).toBe(1);
    expect(Object.keys(preview.legacyOnlyNotes)).toEqual(["1/C"]);
    expect(preview.legacySources).toEqual(["cf-plan:sample"]);
    expect(preview.malformedKeys).toEqual([]);

    // Including legacy-only notes merges both and stays V1-compatible (works in Stage 1 & Stage 2)
    const combined = buildGuestImportDocument(preview, true);
    expect(documentSchemaVersion(combined)).toBe(1);
    expect(combined.notes["1/B"].note).toBe("From cf-work");
    expect(combined.notes["1/C"].note).toBe("From cf-plan");

    // Excluding legacy-only notes returns only primaryDoc
    const primaryOnly = buildGuestImportDocument(preview, false);
    expect(Object.keys(primaryOnly.notes)).toEqual(["1/B"]);

    // Original local storage keys remain completely intact
    expect(storage.getItem(guestV1Key("sample"))).toBe(workRaw);
    expect(storage.getItem(guestLegacyPlanKey("sample"))).toBe(planRaw);

    // Guest reader also surfaces legacy divergence from cf-plan
    const guestRead = readGuestWorkspace("sample", storage);
    expect(guestRead.ok).toBe(true);
    if (guestRead.ok) {
      expect(guestRead.legacyDivergence).not.toBeNull();
      expect(Object.keys(guestRead.legacyDivergence!.legacyOnlyNotes)).toEqual([
        "1/C",
      ]);
      const merged = mergeNonConflictingLegacy(
        guestRead.doc,
        guestRead.legacyDivergence!,
      );
      expect(Object.keys(merged.notes).sort()).toEqual(["1/B", "1/C"]);
    }
  });

  it("applies cf-work-v2 > cf-work > cf-plan precedence on conflicts and imports missing legacy notes", () => {
    const v2Doc: WorkspaceV2 = {
      schemaVersion: 2,
      notes: {
        "1/A": {
          ...mkNote(1, "A", "V2 version"),
          kind: "revision",
          state: "active",
        },
      },
      sessions: [],
    };
    const v1Doc: WorkspaceV1 = {
      notes: {
        "1/A": mkNote(1, "A", "V1 older version"),
        "1/B": mkNote(1, "B", "V1 only"),
      },
      sessions: [],
    };
    const planNotes = {
      "1/B": mkNote(1, "B", "Plan older version"),
      "1/C": mkNote(1, "C", "Plan only"),
    };
    const storage = makeMemoryStorage({
      [guestV2Key("sample")]: JSON.stringify(v2Doc),
      [guestV1Key("sample")]: JSON.stringify(v1Doc),
      [guestLegacyPlanKey("sample")]: JSON.stringify(planNotes),
    });

    const preview = inspectGuestImport("sample", storage);
    expect(preview.primaryKey).toBe("cf-work-v2:sample");
    expect(preview.primarySchema).toBe(2);
    expect(Object.keys(preview.legacyOnlyNotes).sort()).toEqual(["1/B", "1/C"]);
    // For 1/B, cf-work wins over cf-plan
    expect(preview.legacyOnlyNotes["1/B"].note).toBe("V1 only");
    expect(preview.legacyOnlyNotes["1/C"].note).toBe("Plan only");

    const combined = buildGuestImportDocument(preview, true);
    expect(documentSchemaVersion(combined)).toBe(2);
    expect(combined.notes["1/A"].note).toBe("V2 version");
    expect(combined.notes["1/B"].note).toBe("V1 only");
    expect(combined.notes["1/C"].note).toBe("Plan only");
  });

  it("surfaces malformed legacy keys without silently dropping valid sibling keys", () => {
    const storage = makeMemoryStorage({
      [guestV1Key("sample")]: "{not valid json",
      [guestLegacyPlanKey("sample")]: JSON.stringify({
        "1/C": mkNote(1, "C", "Valid plan note"),
      }),
    });

    const preview = inspectGuestImport("sample", storage);
    expect(preview.hasAnyData).toBe(true);
    expect(preview.primaryKey).toBe("cf-plan:sample");
    expect(preview.malformedKeys).toEqual(["cf-work:sample"]);
    expect(buildGuestImportDocument(preview, true).notes["1/C"].note).toBe(
      "Valid plan note",
    );

    const allMalformed = makeMemoryStorage({
      [guestV1Key("broken")]: "corrupt",
      [guestLegacyPlanKey("broken")]: "also corrupt",
    });
    const brokenPreview = inspectGuestImport("broken", allMalformed);
    expect(brokenPreview.hasAnyData).toBe(false);
    expect(brokenPreview.primaryDoc).toBeNull();
    expect(brokenPreview.malformedKeys).toEqual([
      "cf-work:broken",
      "cf-plan:broken",
    ]);
  });

  it("enforces MAX_NOTES and single active session when combining local guest keys", () => {
    const v1Notes: WorkspaceV1["notes"] = {};
    for (let i = 0; i < MAX_NOTES; i++) {
      v1Notes[`${2000 + i}/A`] = mkNote(2000 + i, "A", "Primary");
    }
    const overQuotaStorage = makeMemoryStorage({
      [guestV1Key("quota")]: JSON.stringify({ notes: v1Notes, sessions: [] }),
      [guestLegacyPlanKey("quota")]: JSON.stringify({
        "9999/Z": mkNote(9999, "Z", "Overflow"),
      }),
    });
    const quotaPreview = inspectGuestImport("quota", overQuotaStorage);
    expect(() => buildGuestImportDocument(quotaPreview, true)).toThrow(
      MergeLimitError,
    );
    // Unchecking legacy-only allows importing the 500 primary notes cleanly
    expect(
      Object.keys(buildGuestImportDocument(quotaPreview, false).notes),
    ).toHaveLength(MAX_NOTES);

    const s1 = "00000000-0000-4000-8000-000000000101";
    const s2 = "00000000-0000-4000-8000-000000000102";
    const settings = {
      mode: "Balanced" as const,
      min: 1100,
      max: 1600,
      target: 1400,
      count: 1,
      minutes: 60,
      topic: "",
      fresh: true,
    };
    const conflictStorage = makeMemoryStorage({
      [guestV2Key("conflict")]: JSON.stringify({
        schemaVersion: 2,
        notes: {},
        sessions: [
          {
            id: s1,
            state: "Active",
            created: 1700000000000,
            started: 1700000010000,
            settings,
            items: [{ p: mkNote(1, "A", "").p, role: "Core" }],
          },
        ],
      } satisfies WorkspaceV2),
      [guestV1Key("conflict")]: JSON.stringify({
        notes: {},
        sessions: [
          {
            id: s2,
            state: "Active",
            created: 1700000020000,
            started: 1700000030000,
            settings,
            items: [{ p: mkNote(1, "B", "").p, role: "Core" }],
          },
        ],
      } satisfies WorkspaceV1),
    });
    const conflictPreview = inspectGuestImport("conflict", conflictStorage);
    expect(() => buildGuestImportDocument(conflictPreview, true)).toThrow(
      ActiveSessionConflictError,
    );
  });
});
