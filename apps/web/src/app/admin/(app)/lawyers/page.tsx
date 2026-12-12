"use client";

import { type AdminLawyerRowDto, LAWYER_STATUSES } from "@gal/shared";
import { AdminList } from "@/components/admin-list";
import { LawyerRowLink } from "@/components/admin-rows";

export default function LawyersPage() {
  return (
    <AdminList<AdminLawyerRowDto>
      title="Lawyers"
      intro="Every lawyer, across all firms."
      path="/admin/lawyers"
      searchLabel="Search by name, number or firm"
      statuses={LAWYER_STATUSES}
      row={(lawyer) => <LawyerRowLink key={lawyer.id} lawyer={lawyer} />}
    />
  );
}
