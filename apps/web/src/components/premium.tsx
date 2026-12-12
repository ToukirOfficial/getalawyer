"use client";

import { useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { cn } from "@/lib/utils";

const ease = [0.2, 0.7, 0.2, 1] as const;

/**
 * The premium card (hairline gradient border, inset highlight, layered shadow) with a soft glow
 * that follows the cursor on hover.
 */
export function GlowCard({
  as: Tag = "div",
  className,
  children,
  lift = false,
  ...rest
}: {
  as?: "div" | "li" | "article" | "section";
  className?: string;
  children: React.ReactNode;
  /** Rise a little on hover. For cards that are a link or open something. */
  lift?: boolean;
} & Omit<React.HTMLAttributes<HTMLElement>, "className" | "children">) {
  const ref = useRef<HTMLElement>(null);
  function move(event: React.PointerEvent<HTMLElement>) {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${event.clientX - box.left}px`);
    el.style.setProperty("--my", `${event.clientY - box.top}px`);
  }
  return (
    <Tag
      ref={ref as React.Ref<never>}
      onPointerMove={move}
      className={cn(
        "card-premium text-base",
        lift && "motion-safe:hover:-translate-y-1 hover:shadow-premium",
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Fade and rise into view once, as the page scrolls. Still for people who ask for less motion. */
export function Reveal({
  children,
  delay = 0,
  className,
  as = "div",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
  as?: "div" | "li" | "section";
}) {
  const reduce = useReducedMotion();
  const Tag = motion[as];
  if (reduce) {
    const Plain = as;
    return <Plain className={className}>{children}</Plain>;
  }
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }}
      transition={{ duration: 0.7, delay, ease }}
    >
      {children}
    </Tag>
  );
}

/** A number that ticks up from zero the first time it is seen. */
export function TickNumber({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const count = useMotionValue(0);
  const rounded = useTransform(count, (v) => Math.round(v).toLocaleString("en-GB"));
  useEffect(() => {
    if (!seen) return;
    if (reduce) {
      count.set(value);
      return;
    }
    const controls = animate(count, value, { duration: 1.2, ease });
    return () => controls.stop();
  }, [seen, reduce, value, count]);
  return (
    <motion.span ref={ref} className={cn("tabular-nums", className)}>
      {rounded}
    </motion.span>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The call screen's countdown, ticking each second like the real call room. */
export function CallTimer({ minutes, className }: { minutes: number; className?: string }) {
  // Starts a little into the call, so the preview looks like a call in progress.
  const [left, setLeft] = useState(minutes * 60 - 107);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((s) => (s > 0 ? s - 1 : minutes * 60)), 1000);
    return () => window.clearInterval(id);
  }, [minutes]);
  return (
    <span className={cn("font-mono tabular-nums", className)} aria-label="Time left in the call">
      {pad(Math.floor(left / 60))}:{pad(left % 60)}
    </span>
  );
}

/** A list whose rows tick in one after another when it scrolls into view. */
export function TickList({
  items,
  className,
  rowClassName,
}: {
  items: { title: string; text?: string }[];
  className?: string;
  rowClassName?: string;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
  const reduce = useReducedMotion();
  const on = seen || reduce;
  return (
    <ul ref={ref} className={className}>
      {items.map((item, i) => (
        <motion.li
          key={item.title}
          className={rowClassName}
          initial={reduce ? false : { opacity: 0, x: 16 }}
          animate={on ? { opacity: 1, x: 0 } : undefined}
          transition={{ duration: 0.55, delay: i * 0.12, ease }}
        >
          <motion.span
            aria-hidden
            className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-primary/40 bg-primary/12 text-primary"
            initial={reduce ? false : { scale: 0.4, opacity: 0 }}
            animate={on ? { scale: 1, opacity: 1 } : undefined}
            transition={{ duration: 0.4, delay: i * 0.12 + 0.25, ease }}
          >
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none">
              <motion.path
                d="M3.5 8.5l3 3 6-7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduce ? false : { pathLength: 0 }}
                animate={on ? { pathLength: 1 } : undefined}
                transition={{ duration: 0.45, delay: i * 0.12 + 0.35, ease }}
              />
            </svg>
          </motion.span>
          <span className="grid gap-1">
            <span className="font-medium">{item.title}</span>
            {item.text ? <span className="text-muted-foreground">{item.text}</span> : null}
          </span>
        </motion.li>
      ))}
    </ul>
  );
}
