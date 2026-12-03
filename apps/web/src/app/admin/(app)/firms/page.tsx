"use client";

import { type AdminFirmRowDto, FIRM_STATUSES } from "@gal/shared";
import { AdminList } from "@/components/admin-list";
import { FirmRowLink } from "@/components/admin-rows";

export default function FirmsPage() {
  return (
    <AdminList<AdminFirmRowDto>
      title="Firms"
      intro="Every firm that has signed up."
      path="/admin/firms"
      searchLabel="Search by name or SRA number"
      statuses={FIRM_STATUSES}
      row={(firm) => <FirmRowLink key={firm.id} firm={firm} />}
    />
  );
}
