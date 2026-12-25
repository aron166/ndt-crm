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

/** Fields and buttons that change a setting: off for someone who may not. What only shows or switches a view stays outside. */
export function SettingsFields({ children }: { children: React.ReactNode }) {
  return <fieldset disabled={!useCan("settings.manage")} className={s.set}>{children}</fieldset>;
}

/** Says once per screen why its fields are off. */
export function SettingsNote() {
  return useCan("settings.manage") ? null : <p className={s.note}>You can read these settings. An admin can change them.</p>;
}

/** A settings screen where everything changes something: the note and the fields in one. */
export function SettingsGate({ children }: { children: React.ReactNode }) {
  return <><SettingsNote /><SettingsFields>{children}</SettingsFields></>;
}
