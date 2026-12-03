import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Admin log in", robots: { index: false } };

export default function Page() {
  return <LoginForm area="admin" />;
}
