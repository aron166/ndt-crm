"use client";

import { useMemo, useState } from "react";
import { requestAssetUpload } from "@/app/actions/content";
import { createClient } from "@/lib/supabase/client";

// The name stands here too: storage.ts is server only and must never reach the browser.
const BUCKET = "content-assets";

export interface Upload { path: string; name: string; caption: string }

/** Files going up one after another. What failed stays in the list with the reason. */
export function useUploads(itemId: number, before: Upload[] = []) {
  const supabase = useMemo(() => createClient(), []);
  const [uploads, setUploads] = useState<Upload[]>(before);
  const [going, setGoing] = useState<{ id: string; name: string; status: string; failed?: boolean }[]>([]);
  async function add(files: File[]) {
    for (const file of files) {
      const id = `${file.name}-${Date.now()}-${Math.random()}`;
      const fail = (status: string) => setGoing((all) => all.map((x) => (x.id === id ? { ...x, status, failed: true } : x)));
      setGoing((all) => [...all, { id, name: file.name, status: "Uploading" }]);
      try {
        const res = await requestAssetUpload({ itemId, fileName: file.name, mimeType: file.type, sizeBytes: file.size });
        if (!res.ok) { fail(res.error); continue; }
        const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(res.path, res.token, file);
        if (error) { fail(error.message); continue; }
        setUploads((all) => [...all, { path: res.path, name: file.name, caption: "" }]);
        setGoing((all) => all.filter((x) => x.id !== id));
      } catch {
        fail("Something went wrong. Try again.");
      }
    }
  }
  return {
    uploads, going, add,
    dismiss: (id: string) => setGoing((all) => all.filter((x) => x.id !== id)),
    caption: (path: string, caption: string) => setUploads((all) => all.map((x) => (x.path === path ? { ...x, caption } : x))),
    remove: (path: string) => setUploads((all) => all.filter((x) => x.path !== path)),
  };
}
