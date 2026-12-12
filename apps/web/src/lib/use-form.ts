"use client";

import { useState } from "react";
import { asApiError } from "./api";

/** The busy flag, the per-field messages and the one form message every form needs. */
export function useFormAction() {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  /** Runs the action; returns true if it worked. */
  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await action();
      return true;
    } catch (e) {
      const err = asApiError(e);
      setFields(err.fields);
      setError(Object.keys(err.fields).length ? "Some fields need fixing." : err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { fields, error, busy, run, setError };
}
