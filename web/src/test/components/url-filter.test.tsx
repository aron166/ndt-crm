import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The address answers later than two quick hands. `arrive()` is the moment the page of the last question is there.
const m = vi.hoisted(() => ({ query: "", path: "/companies", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: m.replace, push: m.push }), usePathname: () => m.path, useSearchParams: () => new URLSearchParams(m.query) }));
import { ContentFilters } from "@/app/(app)/marketing/ContentFilters";
import { AddressFilters } from "@/components/pipeline/AddressFilters";
import { UrlPick } from "@/components/UrlPick";
import { UrlSearch } from "@/components/UrlSearch";
import { useUrlFilter } from "@/components/use-url-filter";

const asked = () => (m.replace.mock.calls.at(-1)?.[0] as string).split("?")[1] ?? "";
/** Closes with its choice, as the tag filter does. */
function Tag() {
  const [set] = useUrlFilter(), [open, setOpen] = useState(true);
  return open ? <button onClick={() => { set({ tag: "x" }); setOpen(false); }}>Tag x</button> : null;
}
const Row = () => {
  const now = new URLSearchParams(m.query);
  return <><UrlSearch label="Name" param="search" value={now.get("search") ?? ""} /><UrlPick label="Owner" param="owner" value={now.get("owner") ?? ""} options={[{ value: "2", label: "Anna" }]} /><Tag /></>;
};
let page: ReturnType<typeof render>;
const at = (query: string) => { m.query = query; page.rerender(<Row />); };
const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Name" });
const type = (text: string) => { fireEvent.change(field(), { target: { value: text } }); act(() => { vi.advanceTimersByTime(300); }); };
const own = (value: string) => fireEvent.change(screen.getAllByRole("combobox", { name: "Owner" })[0], { target: { value } });

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); m.query = ""; m.path = "/companies"; page = render(<Row />); });

describe("filters changed faster than the page answers", () => {
  it("each is built on the one before it, whichever control it came from", () => {
    type("kov");
    fireEvent.click(screen.getByText("Tag x"));
    own("2");
    expect(asked()).toBe("search=kov&tag=x&owner=2");
    // One that is taken off again is off.
    own("");
    expect(asked()).toBe("search=kov&tag=x");
  });

  it("a step of them arrives first: the rest is still kept", () => {
    type("kov"); own("2");
    at("search=kov");
    fireEvent.click(screen.getByText("Tag x"));
    expect(asked()).toBe("search=kov&owner=2&tag=x");
    expect(field().value).toBe("kov");
  });

  it("a word still waiting for its moment goes on top of what arrived meanwhile", () => {
    fireEvent.change(field(), { target: { value: "kov" } });
    own("2");
    at("owner=2");
    act(() => { vi.advanceTimersByTime(300); });
    expect(asked()).toBe("owner=2&search=kov");
  });

  it("once it arrived, the address alone counts: Back and a cleared list start from what they show", () => {
    own("2");
    at("owner=2");
    at("");
    type("kov");
    expect(asked()).toBe("search=kov");
  });

  it("a link that came in between wins, and the field says what the list shows", () => {
    type("kov");
    at("step=late");
    expect(field().value).toBe("");
    type("kov");
    expect(asked()).toBe("step=late&search=kov");
  });

  it("a link to the address already open calls the change off", () => {
    const link = document.body.appendChild(document.createElement("a"));
    link.href = "/companies"; link.onclick = (e) => e.preventDefault();
    type("kov"); own("2");
    // In a new tab this page stays as it is asked for.
    fireEvent.click(link, { ctrlKey: true });
    expect(field().value).toBe("kov");
    fireEvent.click(link);
    link.remove();
    expect(field().value).toBe("");
    fireEvent.click(screen.getByText("Tag x"));
    expect(asked()).toBe("tag=x");
    type("kov");
    expect(asked()).toBe("tag=x&search=kov");
  });

  it("the row over Sales and Jobs too", () => {
    page.unmount();
    const row = (params: Record<string, string>) => <><AddressFilters path="/leads" params={params} views={[]} current="" search="Find" picks={[{ key: "owner", label: "Whose", value: params.owner ?? "", options: [{ value: "2", label: "Anna" }] }, { key: "source", label: "From", value: params.source ?? "", options: [{ value: "web", label: "Web" }] }]} /><a href="#top" onClick={(e) => e.preventDefault()}>All of them</a></>;
    render(row({}));
    const word = screen.getByRole<HTMLInputElement>("searchbox", { name: "Find" });
    fireEvent.change(word, { target: { value: "kov" } });
    act(() => { vi.advanceTimersByTime(300); });
    fireEvent.click(screen.getByText("All of them"));
    expect(word.value).toBe("");
    fireEvent.change(screen.getAllByRole("combobox", { name: "From" })[0], { target: { value: "web" } });
    expect(asked()).toBe("source=web");
  });

  it("nothing is carried to another visit of the page", () => {
    own("2");
    page.unmount();
    page = render(<Row />);
    type("kov");
    expect(asked()).toBe("search=kov");
  });

  it("the filters of the content too", () => {
    page.unmount();
    m.path = "/marketing"; m.query = "view=list&page=3";
    render(<ContentFilters campaigns={[{ id: 4, name: "Spring" }]} formats={["blog_post"]} />);
    fireEvent.change(screen.getAllByRole("combobox", { name: "Campaign" })[0], { target: { value: "4" } });
    fireEvent.change(screen.getAllByRole("combobox", { name: "Format" })[0], { target: { value: "blog_post" } });
    expect(asked()).toBe("view=list&campaign=4&format=blog_post");
  });
});
