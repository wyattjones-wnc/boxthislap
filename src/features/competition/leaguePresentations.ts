export type LeagueSnapshot = {
  route: string;
  title: string;
  results: string;
  notes: string;
  savedAt: string;
};

export const presentationKey = "boxthislap.league-presentations.v1";

export function readPresentations(): LeagueSnapshot[] {
  const value: unknown = JSON.parse(
    localStorage.getItem(presentationKey) || "[]",
  );
  if (!Array.isArray(value))
    throw new Error("Saved presentations are invalid.");
  return value.filter(
    (item): item is LeagueSnapshot =>
      !!item &&
      ["route", "title", "results", "notes", "savedAt"].every(
        (key) => typeof item[key] === "string",
      ),
  );
}

export function captureResults(root: Element): string {
  const visible = root.querySelectorAll<HTMLElement>("*");
  const original = root.cloneNode(true) as HTMLElement;
  const originals = original.querySelectorAll<HTMLElement>("*");
  visible.forEach((node, index) => {
    if (getComputedStyle(node).display === "none") originals[index]?.remove();
  });
  original
    .querySelectorAll(
      "[data-presentation-controls], button, select, input, textarea, [hidden], [aria-hidden='true'], [role='tablist']",
    )
    .forEach((node) => node.remove());
  original
    .querySelectorAll("span, strong, div")
    .forEach((node) => node.append(" "));
  original
    .querySelectorAll("td, th, [role='cell'], [role='columnheader']")
    .forEach((node) => node.append(" | "));
  original
    .querySelectorAll("h1, h2, h3, p, tr, article, li, header, [role='row']")
    .forEach((node) => node.append("\n"));
  return (original.textContent || "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function resultPages(text: string): string[] {
  const lines = text.split("\n").flatMap((line) => {
    const words = line.split(/\s+/);
    const wrapped: string[] = [];
    let current = "";
    words.forEach((word) => {
      if (current && current.length + word.length > 95) {
        wrapped.push(current);
        current = "";
      }
      current += `${current ? " " : ""}${word}`;
    });
    if (current) wrapped.push(current);
    return wrapped;
  });
  return Array.from({ length: Math.ceil(lines.length / 12) }, (_, index) =>
    lines.slice(index * 12, (index + 1) * 12).join("\n"),
  );
}

export async function exportPresentations(items: LeagueSnapshot[]) {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const deck = new PptxGenJS();
  deck.layout = "LAYOUT_WIDE";
  deck.author = "Box This Lap";
  deck.title = "League results";
  items.forEach((item) => {
    resultPages(item.results).forEach((page, index) => {
      const slide = deck.addSlide();
      slide.background = { color: "111827" };
      slide.addText(
        `${item.title}${index ? ` (continued ${index + 1})` : ""}`,
        {
          x: 0.5,
          y: 0.3,
          w: 12.3,
          h: 0.65,
          fontSize: 26,
          bold: true,
          color: "FFFFFF",
          breakLine: false,
          fit: "shrink",
        },
      );
      slide.addText(page, {
        x: 0.5,
        y: 1.15,
        w: 12.3,
        h: 5.5,
        fontSize: 20,
        color: "FFFFFF",
        valign: "top",
        fit: "shrink",
      });
      slide.addText(
        `Saved ${new Date(item.savedAt).toLocaleString()} • ${item.route}`,
        { x: 0.5, y: 7, w: 12.3, h: 0.25, fontSize: 10, color: "CBD5E1" },
      );
      slide.addNotes(item.notes);
    });
  });
  await deck.writeFile({ fileName: "box-this-lap-league-results.pptx" });
}
