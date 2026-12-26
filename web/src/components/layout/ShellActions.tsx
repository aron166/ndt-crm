"use client";

import { createContext, useContext } from "react";

/** What a page header may ask of the shell around it. */
const ShellActions = createContext<{ search: () => void }>({ search: () => {} });
export const ShellActionsProvider = ShellActions.Provider;
export const useShellActions = () => useContext(ShellActions);
