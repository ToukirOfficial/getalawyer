import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, ExternalLink, MapPin, Phone } from "lucide-react";
import { RegisterLink } from "@/components/register-link";
import { type FirmPageDto, type PublicServiceDto, SERVICE_MODE_LABELS } from "@gal/shared";
import { formatDayTime, formatDuration, formatPounds, priceLine } from "@/lib/format";
import { publicApi } from "@/lib/server-api";
import { LawyerCard, OnlineBadge, Picture } from "@/components/firm-card";
import { FreeTimes } from "@/components/free-times";
import { ReviewList } from "@/components/review-list";
import { buttonVariants } from "@/components/ui/button";

type Props = { params: Promise<{ slug: string }> };

const INDIVIDUAL_LABEL: Record<FirmPageDto["register"]["regulator"], string> = {
  sra: "Freelance solicitor",
  bsb: "Public Access barrister",
  cilex: "CILEx lawyer",
  iaa: "Immigration adviser",
};

const loadFirm = (slug: string) =>
  /^[a-z0-9-]+$/.test(slug) ? publicApi<FirmPageDto>(`/firms/${slug}`) : null;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const firm = await loadFirm((await params).slug);
  if (!firm) return {};
  return {
    title: `${firm.name}${firm.town ? `, ${firm.town}` : ""}`,
    description: firm.about?.slice(0, 160),
    alternates: { canonical: `/firms/${firm.slug}` },
  };
}

function Detail({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <div>
      <dt className="text-sm font-medium">{title}</dt>
      <dd className="mt-0.5 text-sm whitespace-pre-line text-muted-foreground">{text}</dd>
    </div>
  );
}

/** C-06: everything the SRA price-transparency rules ask for, before the client books. */
function Service({
  slug,
  service,
  vatNote,
}: {
  slug: string;
  service: PublicServiceDto;
  vatNote: string | null;
}) {
  return (
    <li className="rounded-xl border bg-card">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <h3 className="font-semibold">{service.name}</h3>
            <p className="text-sm text-muted-foreground">
              {service.area} · {formatDuration(service.durationMinutes)} ·{" "}
              {service.modes.map((mode) => SERVICE_MODE_LABELS[mode]).join(", ")}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold tabular-nums">
              {service.priceType === "free" ? "Free" : formatPounds(service.pricePence)}
            </p>
            <p className="text-sm text-primary underline underline-offset-4 group-open:hidden">
              Details and booking
            </p>
          </div>
        </summary>
        <div className="grid gap-4 border-t p-4">
          <p className="text-sm">{service.description}</p>
          {service.priceType === "deposit" ? (
            <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm">
              You pay a <strong>{formatPounds(service.depositPence ?? 0)} deposit</strong> when you
              book. The other {formatPounds(service.pricePence - (service.depositPence ?? 0))} is
              paid to the firm directly.
            </p>
          ) : service.priceType === "paid" ? (
            <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm">
              You pay <strong>{priceLine(service)}</strong> when you book. Nothing is added on top.
            </p>
          ) : (
            <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm">
              <strong>Free.</strong> No card is needed.
            </p>
          )}
          <dl className="grid gap-3">
            <Detail title="What is included" text={service.included} />
            <Detail title="What is not included" text={service.notIncluded} />
            <Detail title="Key stages" text={service.keyStages} />
            <Detail title="Typical timescale" text={service.timescale} />
            <Detail title="VAT" text={service.vatNote ?? vatNote} />
          </dl>
          <FreeTimes slug={slug} serviceId={service.id} />
          <Link
            href={`/firms/${slug}/book?service=${service.id}`}
            className={buttonVariants({ size: "touch", className: "w-full sm:w-fit" })}
          >
            {service.priceType === "free" ? "Book this free call" : "Book this appointment"}
          </Link>
        </div>
      </details>
    </li>
  );
}

export default async function FirmPage({ params }: Props) {
  const firm = await loadFirm((await params).slug);
  if (!firm) notFound();
  // C-05, C-07: for an individual lawyer this one page is both the practice and the profile.
  const individual = firm.accountType === "individual";
  const solo = individual ? firm.lawyers[0] : undefined;

  return (
    <div className="grid gap-10 py-8">
      <header className="flex flex-wrap items-start gap-4">
        {solo ? (
          <Picture fileId={solo.photoFileId} name={firm.name} round className="size-24" />
        ) : (
          <Picture fileId={firm.logoFileId} name={firm.name} className="size-20" />
        )}
        <div className="grid min-w-0 flex-1 gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{firm.name}</h1>
          {individual ? (
            <p className="text-sm text-muted-foreground">
              {INDIVIDUAL_LABEL[firm.register.regulator]} working independently
            </p>
          ) : null}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <RegisterLink register={firm.register} />
            <span className="text-muted-foreground">{firm.languages.join(", ")}</span>
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {firm.areas.map((area) => (
              <li
                key={area}
                className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium"
              >
                {area}
              </li>
            ))}
          </ul>
          {firm.online > 0 ? (
            <div>
              <OnlineBadge count={firm.online} />
            </div>
          ) : firm.nextAvailable ? (
            <p className="inline-flex items-center gap-1.5 text-sm">
              <CalendarClock className="size-4 text-primary" aria-hidden />
              Next free appointment:{" "}
              <span className="font-medium">{formatDayTime(firm.nextAvailable)}</span>
            </p>
          ) : null}
        </div>
      </header>

      {firm.about ? (
        <section aria-labelledby="about-heading" className="grid gap-2">
          <h2 id="about-heading" className="text-xl font-semibold tracking-tight">
            About
          </h2>
          <p className="max-w-2xl whitespace-pre-line text-muted-foreground">{firm.about}</p>
          {firm.vatNote ? <p className="text-sm text-muted-foreground">{firm.vatNote}</p> : null}
        </section>
      ) : null}

      {firm.talkNow.length > 0 ? (
        <section aria-labelledby="talk-heading" className="grid gap-3">
          <div>
            <h2 id="talk-heading" className="text-xl font-semibold tracking-tight">
              Talk to a lawyer now
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {firm.online > 0
                ? "By video, as soon as the lawyer accepts. Your card is only charged once you are both in the call."
                : individual
                  ? `By video, when ${firm.name} is online. They are not online right now.`
                  : "By video, when one of the firm's lawyers is online. Nobody is online right now."}
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-3">
            {firm.talkNow.map((block) => (
              <li key={block.minutes} className="rounded-xl border bg-card p-4">
                <p className="text-sm text-muted-foreground">{block.minutes} minutes</p>
                <p className="text-lg font-semibold tabular-nums">
                  {formatPounds(block.pricePence)}
                </p>
              </li>
            ))}
          </ul>
          {firm.online > 0 ? (
            <div className="flex flex-wrap gap-3">
              {firm.lawyers
                .filter((lawyer) => lawyer.online)
                .map((lawyer) => (
                  <Link
                    key={lawyer.id}
                    href={`/lawyers/${lawyer.id}/talk`}
                    className={buttonVariants({ size: "touch" })}
                  >
                    {individual ? "Talk now" : `Talk to ${lawyer.name} now`}
                  </Link>
                ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="services-heading" className="grid gap-3">
        <h2 id="services-heading" className="text-xl font-semibold tracking-tight">
          Book an appointment
        </h2>
        {firm.services.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {individual ? "No services to book yet." : "This firm has no services to book yet."}
          </p>
        ) : (
          <ul className="grid gap-3">
            {firm.services.map((service) => (
              <Service key={service.id} slug={firm.slug} service={service} vatNote={firm.vatNote} />
            ))}
          </ul>
        )}
      </section>

      {firm.lawyers.length > 0 && !individual ? (
        <section aria-labelledby="lawyers-heading" className="grid gap-3">
          <h2 id="lawyers-heading" className="text-xl font-semibold tracking-tight">
            Lawyers
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {firm.lawyers.map((lawyer) => (
              <LawyerCard key={lawyer.id} lawyer={lawyer} />
            ))}
          </ul>
        </section>
      ) : null}

      <ReviewList rating={firm.rating} count={firm.reviews} reviews={firm.reviewList} />

      <section aria-labelledby="offices-heading" className="grid gap-3">
        <h2 id="offices-heading" className="text-xl font-semibold tracking-tight">
          {individual ? "Where to meet" : "Offices"}
        </h2>
        {firm.offices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Works remotely: appointments are by video or phone.
          </p>
        ) : null}
        <ul className="grid gap-3 sm:grid-cols-2">
          {firm.offices.map((office) => (
            <li key={office.mapUrl} className="rounded-xl border bg-card p-4 text-sm">
              <address className="not-italic">
                {office.line1}
                {office.line2 ? `, ${office.line2}` : ""}
                <br />
                {office.town} {office.postcode}
              </address>
              <a
                href={office.mapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline underline-offset-4"
              >
                <MapPin className="size-4" aria-hidden />
                Open in Google Maps
                <span className="sr-only">(new tab)</span>
              </a>
            </li>
          ))}
        </ul>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <a
            href={`tel:${firm.phone}`}
            className="inline-flex min-h-11 items-center gap-1.5 font-medium"
          >
            <Phone className="size-4" aria-hidden />
            {firm.phone}
          </a>
          {firm.website ? (
            <a
              href={firm.website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline underline-offset-4"
            >
              Firm website
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : null}
        </p>
      </section>
    </div>
  );
}
