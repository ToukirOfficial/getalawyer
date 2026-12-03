"use client";

import { PageHeader, useMe } from "@/components/app-shell";
import { CardPanel } from "@/components/billing-panels";

export default function BillingPage() {
  const me = useMe();
  return (
    <>
      <PageHeader title="Billing">
        You pay a fee only when we bring you a new client. Fees are invoiced once a month.
      </PageHeader>
      <CardPanel isOwner={me.role === "owner"} />
    </>
  );
}
