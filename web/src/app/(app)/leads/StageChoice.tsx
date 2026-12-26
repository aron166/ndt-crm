"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CardMove } from "./board/cards";
import s from "./board.module.css";

/** A card was dropped on a column that holds more than one stage of the business. */
export function StageChoice({ moves, onPick, onClose }: { moves: CardMove[]; onPick: (stage: string) => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Move to</DialogTitle></DialogHeader>
        <div className={s.choice}>
          {moves.map((m) => <Button key={m.stage} type="button" variant="outline" onClick={() => onPick(m.stage)}>{m.label}</Button>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
