"use client";

import { createContext, useContext } from "react";
import type { Permission } from "@/lib/access/permissions";
import s from "./access.module.css";

// What the signed-in person may do, so a screen does not offer a button the server would refuse. This is a courtesy:
// the server decides on every action (requirePermission). Without a provider (a component test) everything shows.
const Access = createContext<readonly Permission[] | null>(null);

export function AccessProvider({ permissions, children }: { permissions: readonly Permission[]; children: React.ReactNode }) {
  return <Access.Provider value={permissions}>{children}</Access.Provider>;
}

export function useCan(permission: Permission): boolean {
  const mine = useContext(Access);
  return mine === null || mine.includes(permission);
}

/** A settings screen: readable for everyone, its fields and buttons off for someone who may not change settings. */
export function SettingsGate({ children }: { children: React.ReactNode }) {
  const can = useCan("settings.manage");
  return (
    <>
      {!can && <p className={s.note}>You can read these settings. An admin can change them.</p>}
      <fieldset disabled={!can} className={s.set}>{children}</fieldset>
    </>
  );
}
