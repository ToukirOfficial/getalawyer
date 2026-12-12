import { describe, expect, it } from "vitest";
import { onlineBlockers, presenceStatus } from "./talk-now.js";

const MINUTE = 60_000;
const now = Date.UTC(2026, 11, 4, 12, 0);

describe("presence (PRD 5.3)", () => {
  it("nothing stored means offline", () => {
    expect(presenceStatus(null, now)).toBe("offline");
  });

  it("online lasts 15 minutes after the app was last seen", () => {
    expect(presenceStatus({ status: "online", seenAt: now - 15 * MINUTE }, now)).toBe("online");
    expect(presenceStatus({ status: "online", seenAt: now - 15 * MINUTE - 1 }, now)).toBe(
      "offline",
    );
  });

  it("busy stays busy however long the app has been quiet", () => {
    expect(presenceStatus({ status: "busy", seenAt: now - 60 * MINUTE }, now)).toBe("busy");
  });
});

describe("who may go online (PRD 5.3)", () => {
  const ok = {
    firmApproved: true,
    lawyerApproved: true,
    payoutsReady: true,
    insuranceInDate: true,
    certificateInDate: true,
    hasPrice: true,
  };

  it("allowed when everything is in order", () => {
    expect(onlineBlockers(ok)).toEqual([]);
  });

  it.each(Object.keys(ok) as (keyof typeof ok)[])("refused when %s is false", (key) => {
    expect(onlineBlockers({ ...ok, [key]: false })).toHaveLength(1);
  });

  it("gives every reason at once", () => {
    expect(
      onlineBlockers({ ...ok, firmApproved: false, payoutsReady: false, hasPrice: false }),
    ).toHaveLength(3);
  });
});
