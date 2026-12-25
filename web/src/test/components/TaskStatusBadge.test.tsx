import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TaskStatusBadge } from "@/components/TaskStatusBadge";

describe("TaskStatusBadge", () => {
  it("renders To do for created status", () => {
    render(<TaskStatusBadge status="created" />);
    expect(screen.getByText("To do")).toBeTruthy();
  });

  it("renders To do for legacy not_started status", () => {
    render(<TaskStatusBadge status="not_started" />);
    expect(screen.getByText("To do")).toBeTruthy();
  });

  it("renders In progress for in_progress", () => {
    render(<TaskStatusBadge status="in_progress" />);
    expect(screen.getByText("In progress")).toBeTruthy();
  });

  it("renders Done for done", () => {
    render(<TaskStatusBadge status="done" />);
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("renders Deleted for cancelled", () => {
    render(<TaskStatusBadge status="cancelled" />);
    expect(screen.getByText("Deleted")).toBeTruthy();
  });

  it("falls back gracefully for unknown status", () => {
    render(<TaskStatusBadge status="unknown_xyz" />);
    expect(screen.getByText("To do")).toBeTruthy();
  });
});
