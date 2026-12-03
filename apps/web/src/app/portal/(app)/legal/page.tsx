"use client";

import { PageHeader } from "@/components/app-shell";
import { LegalAccept } from "@/components/legal-accept";

export default function LegalPage() {
  return (
    <>
      <PageHeader title="Agreements">
        The firm terms and the Data Processing Agreement between your firm and Get A Lawyer.
      </PageHeader>
      {/* A full reload so the "new version" notice in the frame goes away. */}
      <LegalAccept onAccepted={() => window.location.reload()} />
    </>
  );
}
