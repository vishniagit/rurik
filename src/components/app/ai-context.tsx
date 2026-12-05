"use client";

import { createContext, useContext } from "react";

const AiContext = createContext(false);

/** Set once in the app layout: AI is switched on and has a key. */
export function AiProvider({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <AiContext.Provider value={on}>{children}</AiContext.Provider>;
}

export const useAi = () => useContext(AiContext);
