import type { BookingSource, FeeType, PriceType } from "@gal/shared";

export interface FeeInput {
  source: BookingSource;
  /** No earlier booking at this firm with the same email or phone (PRD 5.8.2). */
  isNewClient: boolean;
  priceType: PriceType;
  /** The full price of what was booked, in pence. 0 when free. */
  pricePence: number;
  /** What the client's card is charged at booking: the price, or the deposit. 0 when free. */
  chargedPence: number;
  /** Admin settings at the moment of booking. */
  feePercent: number;
  feeMinimumPence: number;
  processingFeePence: number;
}

export interface FeeDecision {
  feeType: FeeType;
  /** The whole fee the firm owes if the booking earns it. */
  feePence: number;
  /** The part Stripe takes from the client's payment as our application fee. */
  applicationFeePence: number;
  /** The part that goes on the firm's monthly invoice. */
  invoicePence: number;
}

/**
 * PRD 5.8. Decided once, when the booking is created, and stored on it.
 * - firm_link: the processing fee on paid bookings, nothing on free ones.
 * - marketplace, returning client: no fee.
 * - marketplace, new client: the larger of fee % × price and the fee minimum.
 * The fee comes out of the client's payment as far as that goes; the rest is invoiced.
 * For a deposit service the percentage is of the full price (plan.md open question 2).
 */
export function decideFee(input: FeeInput): FeeDecision {
  let feeType: FeeType = "none";
  let feePence = 0;

  if (input.source === "firm_link") {
    if (input.priceType !== "free" && input.processingFeePence > 0) {
      feeType = "processing";
      feePence = input.processingFeePence;
    }
  } else if (input.isNewClient) {
    feeType = "new_client";
    // Whole pence, half a penny rounds up.
    const share = Math.round((input.pricePence * input.feePercent) / 100);
    feePence = Math.max(share, input.feeMinimumPence);
    if (feePence === 0) feeType = "none";
  }

  const applicationFeePence = Math.min(feePence, input.chargedPence);
  return { feeType, feePence, applicationFeePence, invoicePence: feePence - applicationFeePence };
}
