import { useEffect, useState } from "react";
import { DraftListCard } from "./DraftListCard";
import { CardImagePreview } from "./NextImagePreview";

export function DraftImageControls() {
  const [values, setValues] = useState({
    name: "",
    imageUrl: "",
    releaseLabel: "Date TBD",
    x: 50,
    y: 50,
  });
  useEffect(() => {
    const form = document.querySelector<HTMLFormElement>(
      "#draft-list-item-form",
    );
    const read = (id: string) =>
      form?.querySelector<HTMLInputElement>(`#draft-list-item-${id}`)?.value ||
      "";
    const update = () =>
      setValues({
        name: read("name"),
        imageUrl: read("image-url"),
        releaseLabel: read("release-date")
          ? new Date(`${read("release-date")}T00:00:00Z`).toLocaleDateString(
              "en-US",
              {
                year: "numeric",
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              },
            )
          : "Date TBD",
        x: Number(read("image-position-x") || 50),
        y: Number(read("image-position-y") || 50),
      });
    form?.addEventListener("input", update);
    return () => form?.removeEventListener("input", update);
  }, []);
  return (
    <div className="next-item-wide next-image-position-controls">
      {values.imageUrl ? (
        <CardImagePreview listSelector="#draft-list-items">
          <DraftListCard
            item={{
              id: "preview",
              sheetId: "preview",
              name: values.name,
              imageUrl: values.imageUrl,
              imagePositionX: values.x,
              imagePositionY: values.y,
              releaseLabel: values.releaseLabel,
              dataUrl: "",
              archived: false,
              drafted: false,
              unavailable: false,
              rank: 1,
            }}
            rank={1}
            dragging={false}
            handle={null}
            preview
          />
        </CardImagePreview>
      ) : null}
      {["x", "y"].map((axis) => (
        <label key={axis} hidden={!values.imageUrl}>
          <span>
            {axis === "x" ? "Horizontal position" : "Vertical position"} (
            {axis === "x" ? values.x : values.y}%)
          </span>
          <input
            id={`draft-list-item-image-position-${axis}`}
            type="range"
            min="0"
            max="100"
            step="1"
            defaultValue="50"
          />
        </label>
      ))}
      {values.imageUrl ? (
        <button
          type="button"
          onClick={() => {
            for (const axis of ["x", "y"]) {
              const input = document.querySelector<HTMLInputElement>(
                `#draft-list-item-image-position-${axis}`,
              );
              if (input) {
                input.value = "50";
                input.dispatchEvent(new Event("input", { bubbles: true }));
              }
            }
          }}
        >
          Center image
        </button>
      ) : null}
    </div>
  );
}
