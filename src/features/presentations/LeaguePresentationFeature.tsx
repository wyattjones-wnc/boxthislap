import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useAppState } from "../../app/providers";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import { RANKINGS_ENDPOINT } from "../../../modules/siteConfig.js";
import type { PresentationId } from "./LeaguePresentationControls";
import styles from "./LeaguePresentations.module.css";
interface Settings {
  leaguePresentationsPublic: boolean;
  presentations: Partial<Record<PresentationId, string>>;
  revision?: number;
}
const channel = location.pathname.split("/").includes("dev") ? "dev" : "main";
async function request(
  admin: boolean,
  body?: Record<string, unknown>,
): Promise<Settings> {
  if (admin && !window.boxThisLapGetManagerAccessToken) {
    await new Promise<void>((resolve, reject) => {
      const ready = () => {
        clearTimeout(timer);
        window.removeEventListener("boxthislap:manager-auth-ready", ready);
        resolve();
      };
      const timer = window.setTimeout(() => {
        window.removeEventListener("boxthislap:manager-auth-ready", ready);
        reject(
          new Error(
            "Sign-in is still loading. Reload presentation settings in a moment.",
          ),
        );
      }, 10000);
      window.addEventListener("boxthislap:manager-auth-ready", ready);
      if (window.boxThisLapGetManagerAccessToken) ready();
    });
  }
  const token = admin ? await window.boxThisLapGetManagerAccessToken?.() : "";
  if (admin && !token)
    throw new Error("Sign in as an administrator to manage presentations.");
  const response = await fetch(
    `${RANKINGS_ENDPOINT}/api/${admin ? "admin/" : ""}site-features?channel=${channel}`,
    {
      method: body ? "PUT" : "GET",
      cache: "no-store",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (
    !response.ok ||
    data.ok === false ||
    typeof data.leaguePresentationsPublic !== "boolean" ||
    !data.presentations ||
    typeof data.presentations !== "object" ||
    (admin && (!Number.isSafeInteger(data.revision) || data.revision < 0))
  )
    throw new Error(data.error || "Presentation settings are unavailable.");
  return data;
}
function validLink(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      /\.(pptx|ppsx|key)$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
export default function LeaguePresentationFeature(
  props:
    { mode: "settings" } | { mode: "present"; presentationId: PresentationId },
) {
  const { session, isOnline } = useAppState();
  const admin = Boolean(session?.isAdmin || session?.manager?.isAdmin);
  const client = useQueryClient();
  const key = [
    "league-presentation-settings",
    channel,
    admin ? "admin" : "public",
    admin ? session?.managerId : "",
  ];
  const query = useQuery({
    queryKey: key,
    queryFn: () => request(admin),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const [urls, setUrls] = useState<Settings["presentations"]>({});
  const [enabled, setEnabled] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (query.data && !dirty) {
      setUrls(query.data.presentations);
      setEnabled(query.data.leaguePresentationsPublic);
      setRevision(query.data.revision);
    }
  }, [query.data, dirty]);
  if (props.mode === "present") {
    const url = query.data?.presentations[props.presentationId];
    if (!admin && (!query.data?.leaguePresentationsPublic || query.isError))
      return null;
    if (!validLink(url))
      return admin ? (
        <div className={styles.actions}>
          <button
            className="league-card-link"
            type="button"
            disabled
            title={
              query.isError
                ? "Presentation settings are unavailable."
                : "Add this presentation file link in Account Settings."
            }
          >
            <Play aria-hidden="true" />
            Present
          </button>
        </div>
      ) : null;
    return (
      <div className={styles.actions}>
        <a
          className="league-card-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Play aria-hidden="true" />
          Present
        </a>
      </div>
    );
  }
  if (!admin) return null;
  return (
    <section
      className={`account-settings-card account-settings-card--stacked ${styles.settings}`}
      aria-labelledby="league-presentations-heading"
    >
      <div>
        <h2 id="league-presentations-heading">League presentations</h2>
        <p>
          Administrators can present while you prepare. Enable access for
          everyone when ready.
        </p>
      </div>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setMessage("");
          try {
            const saved = await request(true, {
              leaguePresentationsPublic: enabled,
              presentations: urls,
              expectedRevision: revision,
            });
            setDirty(false);
            setRevision(saved.revision);
            client.setQueryData(key, saved);
            setMessage("Presentation settings saved.");
            await client.invalidateQueries({
              queryKey: ["league-presentation-settings", channel],
            });
          } catch (error) {
            setMessage((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset
          disabled={busy || query.isLoading || query.isError || !isOnline}
        >
          <label className="toggle-control">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => {
                setDirty(true);
                setEnabled(event.target.checked);
              }}
            />{" "}
            Show Present buttons to everyone
          </label>
          {(["fantasy-critic-2026", "fantasy-office-2026"] as const).map(
            (id) => (
              <FloatingField
                key={id}
                label={`${id === "fantasy-critic-2026" ? "Fantasy Critic" : "Fantasy Office"} 2026 file URL`}
              >
                <input
                  type="url"
                  value={urls[id] || ""}
                  maxLength={1500}
                  placeholder="https://…/presentation.pptx"
                  onChange={(event) => {
                    setDirty(true);
                    setUrls({ ...urls, [id]: event.target.value });
                  }}
                />
              </FloatingField>
            ),
          )}
          <p className={styles.hint}>
            Use direct PowerPoint or Keynote file links.
          </p>
          <button className="action-button" type="submit" disabled={!dirty}>
            {busy ? "Saving…" : "Save"}
          </button>
          {dirty && (
            <button
              type="button"
              onClick={() => {
                setDirty(false);
                setMessage("");
                void query.refetch();
              }}
            >
              Reload saved settings
            </button>
          )}
        </fieldset>
      </form>
      {query.isError && (
        <>
          <p role="alert">{query.error.message}</p>
          <button
            type="button"
            onClick={() => {
              setDirty(false);
              void query.refetch();
            }}
          >
            Reload settings
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
