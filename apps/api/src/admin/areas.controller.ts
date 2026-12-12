import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
} from "@nestjs/common";
import {
  type AdminAreaDto,
  type AreaInput,
  type AreaOrderInput,
  areaOrderSchema,
  areaSchema,
  type IdParam,
  idParamSchema,
  PLATFORM_ROLES,
} from "@gal/shared";
import { AuditService } from "../common/audit.service.js";
import { type AuthUser, CurrentUser, Roles } from "../common/decorators.js";
import { slugify } from "../common/slug.js";
import { PrismaService } from "../prisma/prisma.module.js";

const select = {
  id: true,
  name: true,
  slug: true,
  intro: true,
  crisis: true,
  immigration: true,
  blocked: true,
  sortOrder: true,
} as const;

/** Areas of law: order, crisis flag and blocked flag (personal injury). */
@Controller("admin/areas")
export class AreasController {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Roles(...PLATFORM_ROLES)
  @Get()
  list(): Promise<AdminAreaDto[]> {
    return this.db.areaOfLaw.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select });
  }

  private async nameTaken(name: string, exceptId?: string): Promise<void> {
    const clash = await this.db.areaOfLaw.findFirst({
      where: {
        OR: [{ name: { equals: name, mode: "insensitive" } }, { slug: slugify(name) }],
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new ConflictException("There is already an area with this name");
  }

  @Roles("platform_admin")
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: areaSchema }) body: AreaInput,
  ): Promise<AdminAreaDto> {
    await this.nameTaken(body.name);
    const last = await this.db.areaOfLaw.aggregate({ _max: { sortOrder: true } });
    const area = await this.db.areaOfLaw.create({
      data: { ...body, slug: slugify(body.name), sortOrder: (last._max.sortOrder ?? 0) + 1 },
      select,
    });
    await this.audit.log({
      actor: user,
      action: "area.created",
      entity: "AreaOfLaw",
      entityId: area.id,
      after: { name: area.name, crisis: area.crisis, blocked: area.blocked },
    });
    return area;
  }

  /** The web address (slug) stays the same when the name changes, so links keep working. */
  @Roles("platform_admin")
  @Patch(":id")
  async update(
    @CurrentUser() user: AuthUser,
    @Param({ schema: idParamSchema }) p: IdParam,
    @Body({ schema: areaSchema }) body: AreaInput,
  ): Promise<AdminAreaDto> {
    const before = await this.db.areaOfLaw.findUnique({ where: { id: p.id }, select });
    if (!before) throw new NotFoundException("Area not found");
    await this.nameTaken(body.name, p.id);
    const area = await this.db.areaOfLaw.update({ where: { id: p.id }, data: body, select });
    await this.audit.log({
      actor: user,
      action: "area.updated",
      entity: "AreaOfLaw",
      entityId: area.id,
      before: { name: before.name, crisis: before.crisis, blocked: before.blocked },
      after: { name: area.name, crisis: area.crisis, blocked: area.blocked },
    });
    return area;
  }

  @Roles("platform_admin")
  @HttpCode(204)
  @Put("order")
  async order(@Body({ schema: areaOrderSchema }) body: AreaOrderInput): Promise<void> {
    await this.db.$transaction(
      body.ids.map((id, index) =>
        this.db.areaOfLaw.updateMany({ where: { id }, data: { sortOrder: index + 1 } }),
      ),
    );
  }
}
