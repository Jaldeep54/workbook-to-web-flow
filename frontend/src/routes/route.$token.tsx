import { createFileRoute } from "@tanstack/react-router";

import { DriverRoutePage } from "@/components/driver-route-page";

/**
 * The driver's shared link. Deliberately outside `_authenticated`: the driver
 * has no account, and the unguessable token in the URL is what authorizes it.
 */
export const Route = createFileRoute("/route/$token")({
  component: RouteComponent,
});

function RouteComponent() {
  const { token } = Route.useParams();
  return <DriverRoutePage token={token} />;
}
