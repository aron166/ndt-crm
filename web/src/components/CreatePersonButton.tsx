"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CreatePersonModal } from "@/components/CreatePersonModal";

export function CreatePersonButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CreatePersonModal open={open} onClose={() => setOpen(false)} />
      <button type="button" className="btn primary" onClick={() => setOpen(true)}><Plus aria-hidden />New person</button>
    </>
  );
}
