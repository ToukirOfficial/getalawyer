"use client";

import { PageHeader, useMe } from "@/components/app-shell";
import { PayoutsPanel } from "@/components/billing-panels";

export default function PayoutsPage() {
  const me = useMe();
  return (
    <>
      <PageHeader title="Payouts">How your firm gets paid for bookings.</PageHeader>
      <PayoutsPanel isOwner={me.role === "owner"} returnTo="payouts" />
    </>
  );
}
