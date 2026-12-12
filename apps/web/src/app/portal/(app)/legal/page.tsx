"use client";

import { PageHeader, useReloadMe } from "@/components/app-shell";
import { LegalAccept } from "@/components/legal-accept";

export default function LegalPage() {
  const reloadMe = useReloadMe();
  return (
    <>
      <PageHeader title="Agreements">
        The firm terms and the Data Processing Agreement between your firm and Get A Lawyer.
      </PageHeader>
      {/* Reloading the person makes the "new version" notice in the frame go away. */}
      <LegalAccept onAccepted={reloadMe} />
    </>
  );
}
