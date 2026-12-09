import { useSyncExternalStore } from "react";

/**
 * A short text asked from the person in the middle of an action: the result of a delegated task, the reason for a
 * postponement, what to fix. `askText()` resolves with the text, or null when they cancel. One host component shows it
 * (PromptHost in the app, MPromptHost in the leader app).
 */
export type Ask = { title: string; sub?: string; label: string; placeholder?: string; hint?: string; submit: string };
type Pending = Ask & { resolve: (v: string | null) => void };

let current: Pending | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function askText(a: Ask): Promise<string | null> {
  return new Promise((resolve) => {
    current?.resolve(null);
    current = { ...a, resolve: (v) => { current = null; emit(); resolve(v); } };
    emit();
  });
}

export function useAsk() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current, () => null);
}
