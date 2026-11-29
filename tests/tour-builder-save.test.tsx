import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mocks = vi.hoisted(() => ({ save: vi.fn(async () => ({ id: "tour" })), prices: vi.fn(async () => { throw new Error("pricing unavailable"); }), active: vi.fn(), publish: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: any) => fn }));
vi.mock("@/lib/tour-admin-tools.functions", () => ({
  getTourBuilderOptions: async () => ({ pois: [], classes: [], categories: [], tiers: [] }),
  getTourDraft: async () => ({ tour: { name: "Test Tour", slug: "test-tour", origin_place_id: "start", origin_label: "Edinburgh", destination_place_id: "start", default_duration_hours: 8 }, stops: [{ poi_id: "p", points_of_interest: { name: "Stop", active: true, place_id: "stop" } }], prices: [] }),
  saveTourDraft: mocks.save,
}));
vi.mock("@/lib/tour-hours-admin.functions", () => ({ saveTemplateTourSettings: mocks.prices }));
vi.mock("@/lib/scenic-admin.functions", () => ({ setScenicTemplateActive: mocks.active, publishScenicTemplate: mocks.publish }));
vi.mock("@/components/site/PlaceAutocomplete", () => ({ PlaceAutocomplete: () => null }));
vi.mock("@/components/admin/media/MediaPicker", () => ({ MediaUrlInput: () => null }));
import { TourBuilder } from "@/components/admin/tours/TourBuilder";
describe("tour editor failed pricing save", () => {
  it("does not publish or report success after the price save fails", async () => {
    const saved = vi.fn();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TourBuilder open tourId="tour" onClose={() => {}} onSaved={saved} /></QueryClientProvider>);
    await screen.findByDisplayValue("Test Tour");
    fireEvent.click(screen.getByRole("button", { name: /5\./ }));
    fireEvent.click(screen.getByRole("button", { name: "Publish tour" }));
    await waitFor(() => expect(mocks.prices).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled());
    expect(mocks.active).not.toHaveBeenCalled(); expect(mocks.publish).not.toHaveBeenCalled(); expect(saved).not.toHaveBeenCalled();
  });
});