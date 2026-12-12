import { RECHECK_REGULATORS } from "@gal/shared";
import type { PrismaService } from "../prisma/prisma.module.js";

/** The nightly job (W10.4): a task for every approved account or lawyer now due. */
export async function createDueRechecks(db: PrismaService, day: string): Promise<number> {
  const due = new Date(`${day}T00:00:00Z`);
  const regulators = [...RECHECK_REGULATORS];
  const [firms, lawyers] = await Promise.all([
    db.firm.findMany({
      where: {
        status: "approved",
        regulator: { in: regulators },
        recheckDueOn: { lte: due },
        rechecks: { none: { doneAt: null, lawyerId: null } },
      },
      select: { id: true, recheckDueOn: true },
    }),
    db.lawyerProfile.findMany({
      where: {
        status: "approved",
        regulator: { in: regulators },
        recheckDueOn: { lte: due },
        member: { removedAt: null },
        firm: { accountType: "firm" },
        rechecks: { none: { doneAt: null } },
      },
      select: { id: true, firmId: true, recheckDueOn: true },
    }),
  ]);
  const data = [
    ...firms.map((f) => ({ firmId: f.id, lawyerId: null, dueOn: f.recheckDueOn! })),
    ...lawyers.map((l) => ({ firmId: l.firmId, lawyerId: l.id, dueOn: l.recheckDueOn! })),
  ];
  if (data.length > 0) await db.recheck.createMany({ data });
  return data.length;
}
