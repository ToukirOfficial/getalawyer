import { Brand, SafetyNote } from "./brand";
import { ThemeToggle } from "./theme";

/** The quiet frame around sign-up, login and invite pages. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        {children}
      </main>
      <footer className="px-4 py-5 text-center sm:px-6">
        <SafetyNote className="text-xs" />
      </footer>
    </div>
  );
}

export function AuthHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children ? <p className="mt-1.5 text-sm text-muted-foreground">{children}</p> : null}
    </div>
  );
}
