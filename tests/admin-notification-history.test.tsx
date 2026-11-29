import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({ ...await importOriginal<typeof import("@tanstack/react-start")>(), useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/booking.functions", () => ({ listBookingNotifications: list, retryBookingNotification: vi.fn(), setBookingStatusFn: vi.fn() }));
import { NotificationsPanel } from "@/routes/_authenticated/cabs-booking-pannel/bookings";

beforeEach(() => list.mockReset());
const id = "11111111-1111-4111-8111-111111111111";
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><NotificationsPanel bookingId={id} /></QueryClientProvider>);
  return client;
}
it("retries an unavailable history and reads back the recovered entry", async () => {
  list.mockRejectedValueOnce(new Error("Temporary failure")).mockResolvedValueOnce([{ id: "n1", status: "sent", notification_type: "booking_confirmed", recipient_category: "customer", recipient: "test@example.com", attempt_count: 1 }]);
  mount();
  await screen.findByRole("alert");
  expect(screen.queryByText("0 entries")).not.toBeInTheDocument();
  expect(screen.queryByText("No notifications recorded.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry history" }));
  await screen.findByText("1 entries");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(2);
});
it("shows genuine empty history only after a successful read", async () => {
  list.mockResolvedValue([]);
  mount();
  await screen.findByText("No notifications recorded.");
  expect(screen.getByText("0 entries")).toBeInTheDocument();
});
it("warns on a failed refresh even with cached history", async () => {
  list.mockResolvedValueOnce([{ id: "n1", status: "sent", notification_type: "booking_confirmed", recipient_category: "customer", recipient: "test@example.com", attempt_count: 1 }]).mockRejectedValueOnce(new Error("Temporary failure"));
  const client = mount();
  await screen.findByText("1 entries");
  await client.invalidateQueries({ queryKey: ["admin", "booking-notifications", id] });
  await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  expect(screen.getByText("booking_confirmed · customer")).toBeInTheDocument();
});