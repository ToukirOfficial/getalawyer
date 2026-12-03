import { PageHeader } from "@/components/app-shell";

const SECTIONS: { title: string; rules: [string, string][] }[] = [
  {
    title: "Cancellations",
    rules: [
      [
        "The client cancels before the firm's cut-off",
        "Full refund, automatic. No fee for the firm. Nothing for you to do.",
      ],
      [
        "The client cancels after the cut-off",
        "No refund: the firm keeps the payment or deposit. We charge no fee. Refund by hand only for a good reason, such as illness or a bereavement, and ask the firm first.",
      ],
      [
        "The firm cancels",
        "Full refund, automatic, whenever it happens. The client gets a link to book again. A firm that cancels often is a reason to call them.",
      ],
      [
        "The client wants another time",
        "Before the cut-off they move it themselves from their booking page and the payment moves with it. After the cut-off the firm decides.",
      ],
    ],
  },
  {
    title: "No-shows",
    rules: [
      [
        "The firm says the client did not come",
        "The firm keeps the payment and our fee stands. If the client says they were there, open a dispute and ask both sides what happened.",
      ],
      [
        "The lawyer did not turn up",
        "The client is refunded in full and the firm pays no fee. If the booking shows completed, refund it in full by hand and note why.",
      ],
      [
        "The firm marked nothing",
        "After 48 hours a phone or in-person appointment counts as attended. If the client disagrees, treat it as a dispute.",
      ],
    ],
  },
  {
    title: "Refunds by hand",
    rules: [
      [
        "Who",
        "Platform admins only. Support can prepare the case in a dispute and ask an admin to refund.",
      ],
      [
        "When",
        "Only after the appointment has ended or been cancelled. For one still to come, ask the firm to cancel it: that refunds in full.",
      ],
      [
        "How much",
        "Full when the service was not given. Part when it was cut short: refund the share that was lost. Our fee goes back in the same share.",
      ],
      [
        "Always",
        "Write the reason. It is kept on the booking, shown to the firm, and recorded in the audit log.",
      ],
    ],
  },
  {
    title: "Disputes",
    rules: [
      [
        "Answer within 24 hours",
        "Reply to the client by email or phone, then add a note. The first note stops the 24-hour timer.",
      ],
      [
        "Hear both sides",
        "Ask the firm for its account before deciding. Set the status to waiting while you wait for an answer.",
      ],
      [
        "Settle within 5 working days",
        "Decide, refund if it is due, tell both sides, then mark it resolved with how it ended.",
      ],
      [
        "Complaints about the legal advice itself",
        "We are a marketplace, not a law firm. Point the client to the firm's own complaints process and then the Legal Ombudsman. We can still refund our booking.",
      ],
      [
        "Someone is at risk",
        "If a client seems to be in danger, tell them to call 999. Do not try to handle it in a dispute.",
      ],
    ],
  },
  {
    title: "Fee appeals",
    rules: [
      [
        '"Already my client"',
        "A firm can appeal a new-client fee within 14 days of the booking. Accept when the firm shows it acted for this person before the booking, for example a dated client-care letter or invoice.",
      ],
      [
        "Reject",
        "When there is no proof from before the booking date, or the earlier contact was only an enquiry. Always give the reason.",
      ],
    ],
  },
];

export default function PlaybookPage() {
  return (
    <>
      <PageHeader title="Playbook">
        The rules the team follows for refunds, disputes and appeals. If a case does not fit, ask a
        platform admin before acting.
      </PageHeader>
      <div className="grid max-w-3xl gap-4">
        {SECTIONS.map((section) => (
          <section key={section.title} className="overflow-hidden rounded-xl border bg-card">
            <h2 className="border-b bg-muted/50 px-4 py-2.5 font-sans text-sm font-semibold">
              {section.title}
            </h2>
            <dl className="divide-y text-sm">
              {section.rules.map(([when, what]) => (
                <div key={when} className="grid gap-1 px-4 py-3 sm:grid-cols-[14rem_1fr] sm:gap-4">
                  <dt className="font-medium">{when}</dt>
                  <dd className="text-muted-foreground">{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </>
  );
}
