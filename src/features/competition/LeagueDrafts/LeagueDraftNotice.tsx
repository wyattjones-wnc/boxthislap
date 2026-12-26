import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAppState } from "../../../app/providers";
import { draftLink, draftQueryKey, draftRequest, managerName } from "./api";
import type { Draft } from "./types";
import styles from "./LeagueDraftNotice.module.css";

export default function LeagueDraftNotice() {
  const { session } = useAppState();
  const managerId = session?.managerId || "";
  const client = useQueryClient();
  const [authReady, setAuthReady] = useState(() =>
    Boolean(window.boxThisLapGetManagerAccessToken),
  );
  useEffect(() => {
    const ready = () => setAuthReady(true);
    window.addEventListener("boxthislap:manager-auth-ready", ready);
    if (window.boxThisLapGetManagerAccessToken) ready();
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel("boxthislap-league-drafts");
      channel.onmessage = () => {
        void client.invalidateQueries({ queryKey: ["league-drafts"] });
      };
    } catch {
      /* Navigation and focus still refresh draft status. */
    }
    return () => {
      window.removeEventListener("boxthislap:manager-auth-ready", ready);
      channel?.close();
    };
  }, [client]);
  const query = useQuery({
    queryKey: draftQueryKey(managerId),
    queryFn: () => draftRequest<{ drafts: Draft[] }>("/api/me/drafts", true),
    enabled: Boolean(managerId && authReady),
    staleTime: 30_000,
    refetchInterval: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  if (!authReady || query.isError) return null;
  const drafts = (query.data?.drafts || [])
    .filter(
      (draft) =>
        draft.status === "active" &&
        draft.participants.some((manager) => manager.id === managerId),
    )
    .sort(
      (a, b) =>
        Number(b.schedule[b.picks.length]?.managerId === managerId) -
        Number(a.schedule[a.picks.length]?.managerId === managerId),
    );
  if (!drafts.length) return null;
  return (
    <section className={styles.notices} aria-label="Live league drafts">
      {drafts.map((draft) => {
        const turn = draft.schedule[draft.picks.length];
        const myTurn = turn?.managerId === managerId;
        return (
          <div className={styles.notice} key={draft.id}>
            <p role="status">
              <strong>{draft.name} has started</strong>
              <span>
                {myTurn
                  ? `Your turn · ${turn.substitute ? "Sub pick" : "Pick"} #${turn.number}`
                  : `${managerName(draft, turn?.managerId || "")} is picking`}
              </span>
            </p>
            <a className="action-button" href={draftLink(draft, "active")}>
              {myTurn ? "Make your pick" : "View draft"}
            </a>
          </div>
        );
      })}
    </section>
  );
}
