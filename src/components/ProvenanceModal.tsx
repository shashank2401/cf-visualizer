import { CircleHelp } from "lucide-react";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Badge } from "./ui/badge";
export function ProvenanceModal() {
  return (
    <Dialog>
      <DialogTrigger className="flex items-center gap-2 py-2 text-xs text-muted hover:text-fg">
        <CircleHelp size={16} /> Data &amp; model info
      </DialogTrigger>
      <DialogContent className="space-y-4 text-sm leading-relaxed text-fg-secondary">
        <DialogTitle>Data &amp; model info</DialogTitle>
        <DialogDescription>
          Three sources shape your dashboard.
        </DialogDescription>
        <Badge variant="accent">Official CF</Badge>
        <p>
          Ratings and ranks come from Codeforces. We calculate totals and
          streaks from public submissions. Restricted or missing activity can
          change the counts. Dates include both endpoints in your selected
          timezone.
        </p>
        <Badge variant="coaching">Estimated</Badge>
        <p>
          Topic levels and practice suggestions use your available attempts,
          difficulty and recency. They describe past performance and cannot
          predict rating changes. Sparse evidence leaves more uncertainty.
        </p>
        <Badge>Journal</Badge>
        <p>
          Your outcomes, notes and recall grades are self-reported. Public
          acceptances need confirmation. Choosing a handle doesn’t verify
          ownership. Guest data stays in this browser. Signed-in workspaces are
          private to your account.
        </p>
      </DialogContent>
    </Dialog>
  );
}
