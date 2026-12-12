"use client";

import { PageHeader, useMe } from "@/components/app-shell";
import { CardPanel } from "@/components/billing-panels";
import { InvoicesPanel } from "@/components/firm-billing";

export default function BillingPage() {
  const me = useMe();
  return (
    <>
      <PageHeader title="Billing">
        You pay a fee only when we bring you a new client. Fees are invoiced once a month.
      </PageHeader>
      <CardPanel isOwner={me.role === "owner"} />
      {me.role === "owner" ? <InvoicesPanel /> : null}
    </>
  );
}
