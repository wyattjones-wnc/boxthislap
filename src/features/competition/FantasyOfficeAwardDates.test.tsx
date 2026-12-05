// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  AwardDatesView,
  AwardDateStatus,
  announcementStatus,
} from "./FantasyOfficeAwardDates";
afterEach(cleanup);
const events = [
  {
    id: "winner",
    awardId: "org",
    eventType: "winner" as const,
    eventDate: "2027-03-07",
    completed: false,
  },
  {
    id: "nominee",
    awardId: "org",
    eventType: "nominee" as const,
    eventDate: "2027-01-10",
    completed: false,
  },
];
function show(canEdit = false, completion = "") {
  const complete = vi.fn();
  render(
    <AwardDatesView
      events={events}
      catalog={[{ id: "org", name: "Oscars" }]}
      canEdit={canEdit}
      pending={false}
      awardId=""
      type=""
      range=""
      completion={completion}
      search=""
      edit={vi.fn()}
      complete={complete}
      today="2027-02-01"
    />,
  );
  return complete;
}
it("sorts nominee and winner announcements chronologically with separate date statuses", () => {
  show();
  const rows = screen.getAllByRole("listitem");
  expect(within(rows[0]).getByText("Nominee announcement · Past")).toBeTruthy();
  expect(
    within(rows[1]).getByText("Winner announcement · Upcoming"),
  ).toBeTruthy();
  expect(rows[0].getAttribute("data-status")).toBe("past");
  expect(rows[1].getAttribute("data-status")).toBe("upcoming");
  expect(rows[0].querySelector("svg")).toBeTruthy();
  expect(announcementStatus("2027-02-01", "2027-02-01")).toBe("Today");
});
it("keeps date completion controls read-only for non-admins", () => {
  const complete = show();
  for (const checkbox of screen.getAllByRole("checkbox"))
    expect((checkbox as HTMLInputElement).disabled).toBe(true);
  expect(screen.queryByRole("button")).toBeNull();
  expect(complete).not.toHaveBeenCalled();
});
it("filters the date list by completion", () => {
  show(false, "entered");
  expect(
    screen.getByText("No announcement dates match these filters."),
  ).toBeTruthy();
  expect(screen.queryByRole("listitem")).toBeNull();
});

it("distinguishes missing, partial and complete dates and inherits organization dates", () => {
  const { rerender } = render(<AwardDateStatus events={[]} awardId="org" />);
  expect(
    screen
      .getByRole("img", { name: "No announcement dates entered" })
      .getAttribute("data-dates"),
  ).toBe("0");
  rerender(<AwardDateStatus events={[events[0]]} awardId="org" />);
  expect(
    screen
      .getByRole("img", { name: "One announcement date entered" })
      .getAttribute("data-dates"),
  ).toBe("1");
  rerender(
    <AwardDateStatus events={events} awardId="org" categoryId="category" />,
  );
  const status = screen.getByRole("img", {
    name: "Both announcement dates entered",
  });
  expect(status.getAttribute("data-dates")).toBe("2");
  expect(status.getAttribute("title")).toContain("2027-01-10 (organization)");
  rerender(<AwardDateStatus events={events} awardId="other" />);
  expect(
    screen.getByRole("img", { name: "No announcement dates entered" }),
  ).toBeTruthy();
});
