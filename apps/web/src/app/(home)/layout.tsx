import { SiteShell } from "@/components/site";

/** The home page: its sections set their own container, and the hero and trust band go edge to edge. */
export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell contained={false}>{children}</SiteShell>;
}
