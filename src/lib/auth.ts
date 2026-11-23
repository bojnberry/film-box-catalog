import { getIdentity, requireIdentity } from "../../cursor/identity";

/**
 * On Cursor-hosted private/team apps, require a signed-in viewer.
 * On a home machine (no CURSOR_APP_ID), allow local single-user access.
 */
export async function requireViewer(request: Request) {
  const probe = await getIdentity(request);
  if (!probe.verified && probe.reason === "app_id_unset") {
    return { local: true as const };
  }
  return requireIdentity(request);
}
