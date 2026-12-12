import type { PublicReviewDto } from "@gal/shared";
import { formatDate } from "@/lib/format";
import { Stars } from "./booking-detail";

/** C-05, C-07: reviews from clients who had an appointment. No client names. */
export function ReviewList({
  rating,
  count,
  reviews,
  showLawyer = true,
}: {
  rating: number | null;
  count: number;
  reviews: PublicReviewDto[];
  showLawyer?: boolean;
}) {
  return (
    <section aria-labelledby="reviews-heading" className="grid gap-3">
      <h2 id="reviews-heading" className="text-xl font-semibold tracking-tight">
        Reviews
      </h2>
      {count === 0 || rating === null ? (
        <p className="text-sm text-muted-foreground">
          No reviews yet. Only clients who have had a call or appointment can leave one.
        </p>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Stars rating={Math.round(rating)} />
            <span className="font-medium">{rating.toFixed(1)} out of 5</span>
            <span className="text-muted-foreground">
              from {count} {count === 1 ? "review" : "reviews"}, all from clients who had an
              appointment
            </span>
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {reviews.map((review) => (
              <li key={review.at} className="grid content-start gap-2 rounded-xl border p-4">
                <Stars rating={review.rating} />
                {review.comment ? (
                  <p className="text-sm whitespace-pre-line">{review.comment}</p>
                ) : null}
                <p className="text-sm text-muted-foreground">
                  {showLawyer && review.lawyerName ? `Saw ${review.lawyerName}, ` : ""}
                  {formatDate(review.at)}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
