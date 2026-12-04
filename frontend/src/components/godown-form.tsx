import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { LocationPicker } from "@/components/location-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { routePlansApi, type Godown } from "@/services/route-plan.service";

/**
 * Where every delivery route starts. Set once and reused for all plans; uses
 * the same search-or-drop-a-pin picker as a shop's location.
 */
export function GodownForm({
  initial,
  onSaved,
}: {
  initial: Godown | null;
  onSaved?: (godown: Godown) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(initial?.name ?? "Godown");
  const [address, setAddress] = useState("");
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(
    initial ? { latitude: initial.latitude, longitude: initial.longitude } : null,
  );

  const save = useMutation({
    mutationFn: (godown: Godown) => routePlansApi.saveGodown(godown),
    onSuccess: (godown) => {
      toast.success("Godown location saved");
      void qc.invalidateQueries({ queryKey: ["route_godown"] });
      onSaved?.(godown);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="godown-name">Godown name</Label>
        <Input id="godown-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <LocationPicker
        address={address}
        latitude={location?.latitude ?? null}
        longitude={location?.longitude ?? null}
        required
        onLocationChange={(loc) => {
          setLocation({ latitude: loc.latitude, longitude: loc.longitude });
          if (loc.address) setAddress(loc.address);
        }}
      />
      <Button
        type="button"
        disabled={!location || !name.trim() || save.isPending}
        onClick={() => location && save.mutate({ name: name.trim(), ...location })}
      >
        {save.isPending ? "Saving…" : "Save godown location"}
      </Button>
    </div>
  );
}
