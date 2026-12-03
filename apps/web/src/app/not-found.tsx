import Link from "next/link";
import { Brand, SafetyNote } from "@/components/brand";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center px-4 sm:px-6">
        <Brand />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <p className="text-sm font-medium text-muted-foreground">404</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">This page does not exist</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old, or the address may have a typo.
        </p>
        <Link href="/" className={buttonVariants({ size: "touch", className: "mt-6 w-fit" })}>
          Go to the home page
        </Link>
      </main>
      <footer className="px-4 py-5 sm:px-6">
        <SafetyNote className="text-xs" />
      </footer>
    </div>
  );
}
