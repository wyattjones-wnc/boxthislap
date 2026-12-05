import {
  CalendarCheck,
  CalendarClock,
  CalendarX,
  ClipboardList,
  Pencil,
  Trophy,
} from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { ContainedDialog } from "../../components/ContainedDialog/ContainedDialog";
import { FloatingField } from "../../components/FloatingField/FloatingField";
import styles from "./FantasyOfficeAwards.module.css";

export interface AwardAnnouncement {
  id: string;
  awardId: string;
  categoryId?: string | null;
  eventType: "nominee" | "winner";
  eventDate: string;
  completed: boolean;
}
interface Organization {
  id: string;
  name: string;
  categories?: { id: string; name: string }[];
}
export function localAnnouncementDay() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function announcementStatus(
  date: string,
  today = localAnnouncementDay(),
) {
  return date < today ? "Past" : date === today ? "Today" : "Upcoming";
}
export function AwardDatesView({
  events,
  catalog,
  canEdit,
  pending,
  error,
  awardId,
  type,
  range,
  completion,
  search,
  edit,
  complete,
  today = localAnnouncementDay(),
}: {
  events: AwardAnnouncement[];
  catalog: Organization[];
  canEdit: boolean;
  pending: boolean;
  error?: string;
  awardId: string;
  type: string;
  range: string;
  completion: string;
  search: string;
  edit: (event: AwardAnnouncement) => void;
  complete: (event: AwardAnnouncement, checked: boolean) => void;
  today?: string;
}) {
  const organizations = new Map(
    catalog.map((organization) => [organization.id, organization]),
  );
  const scheduled = events.filter((event) => event.eventDate);
  const rows = scheduled
    .filter((event) => {
      const organization = organizations.get(event.awardId);
      const category = organization?.categories?.find(
        (category) => category.id === event.categoryId,
      );
      return (
        (!awardId || event.awardId === awardId) &&
        (!type || event.eventType === type) &&
        (!range ||
          announcementStatus(event.eventDate, today).toLowerCase() === range) &&
        (!completion || event.completed === (completion === "entered")) &&
        (!search.trim() ||
          [organization?.name, category?.name, event.eventType, event.eventDate]
            .join(" ")
            .toLowerCase()
            .includes(search.trim().toLowerCase()))
      );
    })
    .sort(
      (first, second) =>
        first.eventDate.localeCompare(second.eventDate) ||
        first.eventType.localeCompare(second.eventType) ||
        (organizations.get(first.awardId)?.name || "").localeCompare(
          organizations.get(second.awardId)?.name || "",
        ) ||
        first.id.localeCompare(second.id),
    );
  return (
    <section aria-label="Award announcement dates">
      {pending && <p role="status">Saving…</p>}
      {error && <p role="alert">{error}</p>}
      {!scheduled.length ? (
        <p>No announcement dates have been set.</p>
      ) : !rows.length ? (
        <p role="status">No announcement dates match these filters.</p>
      ) : null}
      <ol className={styles.dateList}>
        {rows.map((event) => {
          const organization = organizations.get(event.awardId);
          const category = organization?.categories?.find(
            (category) => category.id === event.categoryId,
          );
          const Icon = event.eventType === "nominee" ? ClipboardList : Trophy;
          const label =
            event.eventType === "nominee"
              ? "Nominee announcement"
              : "Winner announcement";
          const name = [
            organization?.name || "Organization unavailable",
            category?.name,
          ]
            .filter(Boolean)
            .join(" · ");
          const status = announcementStatus(event.eventDate, today);
          return (
            <li
              key={event.id}
              className={styles.dateRow}
              data-status={status.toLowerCase()}
              data-completed={event.completed}
            >
              <div className={styles.dateInfo}>
                <strong>
                  <Icon aria-hidden="true" />
                  {name}
                </strong>
                <span>
                  {label} · {status}
                  {event.completed ? " · Entered" : ""}
                </span>
              </div>
              <time dateTime={event.eventDate}>
                {new Date(`${event.eventDate}T12:00:00`).toLocaleDateString(
                  undefined,
                  { month: "short", day: "numeric", year: "numeric" },
                )}
              </time>
              <input
                type="checkbox"
                aria-label={`${name} ${label.toLowerCase()} entered`}
                title="Entered"
                checked={event.completed}
                disabled={!canEdit || pending}
                onChange={(eventChange) =>
                  complete(event, eventChange.target.checked)
                }
              />
              {canEdit && (
                <button
                  type="button"
                  className="icon-action-button"
                  aria-label={`Edit ${name} ${label.toLowerCase()}`}
                  title="Edit announcement date"
                  disabled={pending}
                  onClick={() => edit(event)}
                >
                  <Pencil aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
export function AnnouncementDateFields({
  events,
  awardId,
  categoryId = null,
}: {
  events: AwardAnnouncement[];
  awardId?: string;
  categoryId?: string | null;
}) {
  const find = (type: string) =>
    events.find(
      (event) =>
        event.awardId === awardId &&
        (event.categoryId || null) === categoryId &&
        event.eventType === type,
    )?.eventDate || "";
  return (
    <details>
      <summary>Announcement dates</summary>
      <div className={styles.form}>
        <FloatingField label="Nominee announcement date">
          <input
            name="nomineeDate"
            type="date"
            defaultValue={find("nominee")}
          />
        </FloatingField>
        <FloatingField label="Winner announcement date">
          <input name="winnerDate" type="date" defaultValue={find("winner")} />
        </FloatingField>
      </div>
    </details>
  );
}
export function AnnouncementEditor({
  event,
  catalog,
  events,
  pending,
  error,
  close,
  save,
}: {
  event?: AwardAnnouncement;
  catalog: Organization[];
  events: AwardAnnouncement[];
  pending: boolean;
  error?: string;
  close: () => void;
  save: (body: object, id?: string) => void;
}) {
  const formId = useId();
  const [awardId, setAwardId] = useState(event?.awardId || "");
  const [categoryId, setCategoryId] = useState(event?.categoryId || "");
  const [type, setType] = useState(event?.eventType || "nominee");
  const [date, setDate] = useState(event?.eventDate || "");
  const [entered, setEntered] = useState(Boolean(event?.completed));
  const [message, setMessage] = useState("");
  const organization = catalog.find(
    (organization) => organization.id === awardId,
  );
  const submit = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    setMessage("");
    const existing = events.find(
      (row) =>
        row.awardId === awardId &&
        (row.categoryId || "") === categoryId &&
        row.eventType === type &&
        row.id !== event?.id,
    );
    if (existing?.eventDate) {
      setMessage("This announcement already exists. Edit its existing date.");
      return;
    }
    save(
      {
        awardId,
        categoryId: categoryId || null,
        eventType: type,
        eventDate: date,
        completed: entered,
      },
      event?.id || existing?.id,
    );
  };
  return (
    <ContainedDialog
      title="Announcement date"
      close={close}
      footer={
        <button
          type="submit"
          form={formId}
          className="action-button"
          disabled={pending}
        >
          {pending ? "Saving…" : "Save"}
        </button>
      }
    >
      <form className={styles.form} id={formId} onSubmit={submit}>
        <FloatingField label="Organization">
          <select
            required
            disabled={Boolean(event)}
            value={awardId}
            onChange={(change) => {
              setAwardId(change.target.value);
              setCategoryId("");
            }}
          >
            <option value="">Select organization</option>
            {catalog.map((organization) => (
              <option key={organization.id} value={organization.id}>
                {organization.name}
              </option>
            ))}
          </select>
        </FloatingField>
        <FloatingField label="Award">
          <select
            disabled={Boolean(event)}
            value={categoryId}
            onChange={(change) => setCategoryId(change.target.value)}
          >
            <option value="">Organization-wide</option>
            {organization?.categories?.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </FloatingField>
        <FloatingField label="Announcement type">
          <select
            disabled={Boolean(event)}
            value={type}
            onChange={(change) =>
              setType(change.target.value as "nominee" | "winner")
            }
          >
            <option value="nominee">Nominee announcement</option>
            <option value="winner">Winner announcement</option>
          </select>
        </FloatingField>
        <FloatingField label="Announcement date">
          <input
            required
            type="date"
            value={date}
            onChange={(change) => {
              setDate(change.target.value);
              if (change.target.value !== event?.eventDate) setEntered(false);
            }}
          />
        </FloatingField>
        <label>
          <input
            type="checkbox"
            checked={entered}
            onChange={(change) => setEntered(change.target.checked)}
          />{" "}
          Entered
        </label>
        {(error || message) && <p role="alert">{error || message}</p>}
      </form>
    </ContainedDialog>
  );
}

export function AwardDateStatus({
  events,
  awardId,
  categoryId,
}: {
  events: AwardAnnouncement[];
  awardId: string;
  categoryId?: string;
}) {
  const dates = (["nominee", "winner"] as const).map((type) => {
    const specific = events.find(
      (event) =>
        event.awardId === awardId &&
        (event.categoryId || "") === (categoryId || "") &&
        event.eventType === type &&
        event.eventDate,
    );
    return (
      specific ||
      (categoryId
        ? events.find(
            (event) =>
              event.awardId === awardId &&
              !event.categoryId &&
              event.eventType === type &&
              event.eventDate,
          )
        : undefined)
    );
  });
  const count = dates.filter(Boolean).length;
  const label =
    count === 2
      ? "Both announcement dates entered"
      : count === 1
        ? "One announcement date entered"
        : "No announcement dates entered";
  const detail = dates
    .map(
      (event, index) =>
        `${index === 0 ? "Nominee" : "Winner"}: ${event ? event.eventDate + (categoryId && !event.categoryId ? " (organization)" : "") : "not set"}`,
    )
    .join("; ");
  const Icon =
    count === 2 ? CalendarCheck : count === 1 ? CalendarClock : CalendarX;
  return (
    <span
      className={styles.dateIndicator}
      data-dates={count}
      role="img"
      aria-label={label}
      title={`${label}. ${detail}`}
    >
      <Icon aria-hidden="true" />
    </span>
  );
}
