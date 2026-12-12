"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { BookingTokenDto } from "@gal/shared";
import { api, asApiError } from "@/lib/api";
import { FormError } from "@/components/form";

/** Where a bank's own approval page sends the client back to after paying. */
function Return() {
  const router = useRouter();
  const checkout = useSearchParams().get("checkout");
  const valid = checkout !== null && /^[0-9a-f-]{36}$/.test(checkout);
  const [failure, setFailure] = useState<string>();
  const error = valid
    ? failure
    : "This link is not complete. Check your email for your booking confirmation.";

  useEffect(() => {
    if (!valid) return;
    api<BookingTokenDto>(`/public/checkouts/${checkout}/confirm`, { method: "POST" })
      .then((done) => router.replace(`/booking/${done.token}`))
      .catch((e: unknown) => setFailure(asApiError(e).message));
  }, [valid, checkout, router]);

  return (
    <div className="grid gap-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Finishing your booking</h1>
      {error ? (
        <FormError message={error} />
      ) : (
        <p role="status" className="text-muted-foreground">
          Checking your payment…
        </p>
      )}
    </div>
  );
}

export default function ReturnPage() {
  return (
    <Suspense>
      <Return />
    </Suspense>
  );
}
