import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, ExternalLink } from "lucide-react";
import { type LawyerPageDto, REGULATOR_LABELS } from "@gal/shared";
import { formatDuration, formatPounds } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { OnlineBadge, Picture } from "@/components/firm-card";
import { ReviewList } from "@/components/review-list";
import { buttonVariants } from "@/components/ui/button";

type Props = { params: Promise<{ id: string }> };

const loadLawyer = (id: string) =>
  /^[0-9a-f-]{36}$/.test(id) ? publicApi<LawyerPageDto>(`/lawyers/${id}`) : null;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lawyer = await loadLawyer((await params).id);
  if (!lawyer) return {};
  return {
    title: `${lawyer.name} — ${lawyer.firm.name}`,
    description: `${lawyer.name}, ${lawyer.areas.join(", ")} lawyer at ${lawyer.firm.name}.`,
  };
}

export default async function LawyerPage({ params }: Props) {
  const lawyer = await loadLawyer((await params).id);
  if (!lawyer) notFound();

  return (
    <div className="grid max-w-2xl gap-8 py-8">
      <header className="flex flex-wrap items-start gap-4">
        <Picture fileId={lawyer.photoFileId} name={lawyer.name} round className="size-24" />
        <div className="grid min-w-0 flex-1 gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{lawyer.name}</h1>
          <p>
            <Link
              href={`/firms/${lawyer.firm.slug}`}
              className="font-medium text-primary underline underline-offset-4"
            >
              {lawyer.firm.name}
            </Link>
          </p>
          <a
            href={lawyer.registerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ok underline-offset-4 hover:underline"
          >
            <BadgeCheck className="size-4" aria-hidden />
            {REGULATOR_LABELS[lawyer.regulator]} · No. {lawyer.regulatorNumber}
            <ExternalLink className="size-3.5" aria-hidden />
            <span className="sr-only">(opens the regulator&apos;s register in a new tab)</span>
          </a>
          {lawyer.online ? (
            <div className="flex flex-wrap items-center gap-3">
              <OnlineBadge />
              <Link
                href={`/lawyers/${lawyer.id}/talk`}
                className={buttonVariants({ size: "touch" })}
              >
                Talk to {lawyer.name.split(" ")[0]} now
              </Link>
            </div>
          ) : null}
        </div>
      </header>

      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-sm font-medium">Areas of law</dt>
          <dd className="mt-0.5 text-muted-foreground">{lawyer.areas.join(", ")}</dd>
        </div>
        <div>
          <dt className="text-sm font-medium">Languages</dt>
          <dd className="mt-0.5 text-muted-foreground">{lawyer.languages.join(", ")}</dd>
        </div>
      </dl>

      <section aria-labelledby="services-heading" className="grid gap-3">
        <h2 id="services-heading" className="text-xl font-semibold tracking-tight">
          What {lawyer.name.split(" ")[0]} offers
        </h2>
        {lawyer.services.length === 0 ? (
          <p className="text-sm text-muted-foreground">No appointments to book yet.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {lawyer.services.map((service) => (
              <li key={service.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-medium">{service.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatDuration(service.durationMinutes)}
                  </p>
                </div>
                <p className="font-semibold tabular-nums">
                  {service.priceType === "free" ? "Free" : formatPounds(service.pricePence)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Link
          href={`/firms/${lawyer.firm.slug}`}
          className={buttonVariants({ size: "touch", className: "w-fit" })}
        >
          See prices and free times
        </Link>
      </section>

      <ReviewList
        rating={lawyer.rating}
        count={lawyer.reviews}
        reviews={lawyer.reviewList}
        showLawyer={false}
      />
    </div>
  );
}
