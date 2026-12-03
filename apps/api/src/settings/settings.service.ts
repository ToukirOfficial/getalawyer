import { Inject, Injectable } from "@nestjs/common";
import { SETTING_KEYS, type SettingKey, SETTINGS, type Settings } from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import type { AuthUser } from "../common/decorators.js";
import { PrismaService } from "../prisma/prisma.module.js";

/** Platform settings (A-12). A key with no row uses the PRD's default. */
@Injectable()
export class SettingsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async get(): Promise<Settings> {
    const rows = await this.db.setting.findMany();
    const saved = new Map(rows.map((row) => [row.key, row.value]));
    return Object.fromEntries(
      SETTING_KEYS.map((key) => [key, saved.get(key) ?? SETTINGS[key].default]),
    ) as Settings;
  }

  /** The lowest and highest price a firm may set (PRD 5.2). */
  async priceLimits(): Promise<{ minPence: number; maxPence: number }> {
    const settings = await this.get();
    return { minPence: settings.priceMinPence, maxPence: settings.priceMaxPence };
  }

  async save(user: AuthUser, input: Settings): Promise<Settings> {
    const before = await this.get();
    const changed = SETTING_KEYS.filter((key: SettingKey) => before[key] !== input[key]);
    if (changed.length === 0) return before;
    await this.db.$transaction(async (tx) => {
      for (const key of changed) {
        await tx.setting.upsert({
          where: { key },
          create: { key, value: input[key] },
          update: { value: input[key] },
        });
      }
      await this.audit.log(
        {
          actor: user,
          action: "settings.updated",
          entity: "Setting",
          before: Object.fromEntries(changed.map((key) => [key, before[key]])),
          after: Object.fromEntries(changed.map((key) => [key, input[key]])),
        },
        tx,
      );
    });
    return this.get();
  }
}
