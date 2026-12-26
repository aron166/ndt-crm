"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { CreateCompanyModal } from "@/components/CreateCompanyModal";

export function CreateCompanyButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <CreateCompanyModal open={open} onClose={() => setOpen(false)} />
      <button type="button" className="btn primary" onClick={() => setOpen(true)}><Plus aria-hidden />New company</button>
    </>
  );
}
