import { Check, Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  routeLinkUrl,
  whatsappShareUrl,
  type RoutePlan,
  type StopStatus,
} from "@/services/route-plan.service";
import { useState } from "react";

/** Polling interval for the office tracker — "real time" without a socket. */
export const TRACKER_REFRESH_MS = 10_000;

export function ProgressBar({ plan }: { plan: RoutePlan }) {
  return (
    <div className="min-w-32">
      <div className="mb-1 flex justify-between text-xs">
        <span className="font-medium">
          {plan.progress.delivered}/{plan.progress.total}
        </span>
        <span className="text-muted-foreground">{plan.progress.percent}%</span>
      </div>
      <Progress value={plan.progress.percent} />
    </div>
  );
}

export function PlanStateBadge({ plan }: { plan: RoutePlan }) {
  if (plan.status === "Closed") return <Badge variant="secondary">Link closed</Badge>;
  if (plan.expired) return <Badge variant="secondary">Link expired</Badge>;
  const { state } = plan.progress;
  if (state === "Completed") return <Badge className="bg-green-600 text-white">Completed</Badge>;
  if (state === "In progress") return <Badge>In progress</Badge>;
  return <Badge variant="outline">Not started</Badge>;
}

export function StopStatusBadge({ status }: { status: StopStatus }) {
  if (status === "Delivered") return <Badge className="bg-green-600 text-white">Delivered</Badge>;
  if (status === "Cancelled") return <Badge variant="destructive">Cancelled</Badge>;
  return <Badge variant="outline">Pending</Badge>;
}

/** Copy-link and WhatsApp buttons for a plan (office view, which has the token). */
export function ShareButtons({ plan, compact = false }: { plan: RoutePlan; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!plan.token) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(routeLinkUrl(plan.token!));
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy the link");
    }
  };
  return (
    <div className="flex gap-2">
      <Button variant="outline" size={compact ? "sm" : "default"} onClick={copy}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {compact ? null : " Copy link"}
      </Button>
      <Button asChild variant="outline" size={compact ? "sm" : "default"}>
        <a href={whatsappShareUrl(plan, plan.driver_phone)} target="_blank" rel="noreferrer">
          <MessageCircle className="size-4 text-green-600" />
          {compact ? null : " WhatsApp"}
        </a>
      </Button>
    </div>
  );
}
