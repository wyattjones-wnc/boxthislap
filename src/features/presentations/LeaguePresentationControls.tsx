import { lazy, Suspense } from "react";
import { useAppState } from "../../app/providers";
const Feature = lazy(() => import("./LeaguePresentationFeature"));
export type PresentationId = "fantasy-critic-2026" | "fantasy-office-2026";
export function LeaguePresentButton({
  presentationId,
}: {
  presentationId: PresentationId;
}) {
  const { route } = useAppState();
  const target =
    presentationId === "fantasy-office-2026"
      ? `${presentationId}-results`
      : presentationId;
  if (route !== target) return null;
  return (
    <Suspense fallback={null}>
      <Feature mode="present" presentationId={presentationId} />
    </Suspense>
  );
}
export function LeaguePresentationSetting() {
  const { route, session } = useAppState();
  if (
    route !== "account-settings" ||
    !(session?.isAdmin || session?.manager?.isAdmin)
  )
    return null;
  return (
    <Suspense fallback={null}>
      <Feature mode="settings" />
    </Suspense>
  );
}
