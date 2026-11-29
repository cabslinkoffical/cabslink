import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { getDashboardStats } from "@/lib/admin.functions";
import {
  CalendarCheck, Car, Clock, CheckCircle2, Ban, UserCog, Users,
  CreditCard, TrendingUp, Wallet, AlertCircle, Activity, X, MapPin,
} from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  BarChart, Bar, Cell, PieChart, Pie,
} from "recharts";
import { StatCard, MiniStat, StatusBadge } from "@/components/admin/ui";
import { AreaGateway } from "@/components/admin/AreaGateway";

const statsOpts = queryOptions({ queryKey: ["admin", "stats"], queryFn: () => getDashboardStats() });

export const Route = createFileRoute("/_authenticated/cabs-booking-pannel/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Cabslink Admin" },
      { name: "description", content: "Cabslink staff console: dashboard." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(statsOpts),
  errorComponent: ({ error }) => <div className="p-8 text-destructive">{error instanceof Error ? error.message : String(error)}</div>,
  notFoundComponent: () => <div className="p-8">Not found</div>,
  component: Dashboard,
});

const STATUS_COLORS: Record<string, string> = {
  new: "#dfaf26", pending_allocation: "#dfaf26",
  confirmed: "#0e182c", assigned: "#0e182c",
  on_way: "#dfaf26", in_progress: "#dfaf26",
  completed: "#0e182c", cancelled: "#dfaf26", bidding: "#0e182c",
};

function fmt(n: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);
}

function Dashboard() {
  const { data } = useSuspenseQuery(statsOpts);
  const { totals, seriesDaily, monthly, byVehicle, byStatus, topPickups, topDropoffs, recentBookings } = data;

  const kpis = [
    { label: "Transfer bookings", value: totals.bookings, icon: CalendarCheck, accent: "text-primary" },
    { label: "Booked today", value: totals.newToday, icon: CalendarCheck, accent: "text-primary" },
    { label: "Upcoming", value: totals.upcoming, icon: Clock, accent: "text-warning" },
    { label: "Total Revenue", value: fmt(totals.totalRevenue), icon: Wallet, accent: "text-success" },
    { label: "Today's Revenue", value: fmt(totals.todayRevenue), icon: TrendingUp, accent: "text-success" },
    { label: "This Month", value: fmt(totals.monthRevenue), icon: TrendingUp, accent: "text-success" },
  ];

  const pipeline = [
    { label: "Need a driver", value: totals.pendingAllocation, icon: AlertCircle },
    { label: "Awaiting payment", value: totals.awaitingPayment, icon: CreditCard },
    { label: "Confirmed / assigned", value: totals.allocated, icon: UserCog },
    { label: "On the road", value: totals.inProgress, icon: Activity },
    { label: "Completed", value: totals.completed, icon: CheckCircle2 },
    { label: "Cancelled / rejected", value: totals.cancelled, icon: Ban },
    { label: "Tour bookings", value: totals.tours, icon: MapPin },
    { label: "Deleted", value: totals.deleted, icon: X },
    { label: "Pending payments", value: fmt(totals.pendingPayments), icon: CreditCard },
    { label: "Fleet vehicles", value: totals.vehiclesTotal, icon: Car },
    { label: "Active drivers", value: totals.driversActive, icon: UserCog },
    { label: "Customers", value: totals.customersActive, icon: Users },
  ];


  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/London" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });

  const pieData = Object.entries(byStatus).map(([name, value]) => ({ name: name.replace(/_/g, " "), value, fill: STATUS_COLORS[name] ?? "#0e182c" }));

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-gold-ink" suppressHydrationWarning>{today}</p>
          <h1 className="font-display text-2xl font-semibold tracking-tight md:text-[1.9rem]" suppressHydrationWarning>{greeting}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Here is how Cabslink is doing. Open bookings or settings below.</p>
        </div>
      </header>

      <AreaGateway totals={totals} />

      <div className="flex items-center gap-3 pt-2">
        <h2 className="font-display text-lg font-semibold">Figures</h2>
        <span className="h-px flex-1 bg-border" />
        <Link to="/cabs-booking-pannel/analytics" className="text-xs font-semibold text-gold-ink hover:underline">Website analytics →</Link>
        <Link to="/cabs-booking-pannel/reports" className="text-xs font-semibold text-gold-ink hover:underline">Reports →</Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map(k => <StatCard key={k.label} {...k} />)}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
        {pipeline.map(p => <MiniStat key={p.label} {...p} />)}
      </div>


      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 admin-card p-5">
          <h2 className="font-display font-semibold mb-1">Bookings — last 30 days</h2>
          <p className="text-xs text-muted-foreground mb-4">Daily booking creation trend.</p>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={seriesDaily}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(14,24,44,0.10)" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={d => d.slice(5)} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid rgba(14,24,44,0.12)", borderRadius: 12, boxShadow: "0 18px 40px -24px rgba(14,24,44,0.45)", fontSize: 12 }} />
                <Line type="monotone" dataKey="count" stroke="#dfaf26" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="admin-card p-5">
          <h2 className="font-display font-semibold mb-4">Booking Status</h2>
          <div className="h-64">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                  {pieData.map((d, i) => <Cell key={i} fill={d.fill} />)}
                </Pie>
                <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid rgba(14,24,44,0.12)", borderRadius: 12, boxShadow: "0 18px 40px -24px rgba(14,24,44,0.45)", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-1 mt-2">
            {pieData.map(d => (
              <div key={d.name} className="flex items-center gap-1.5 text-[11px]">
                <span className="size-2 rounded-full" style={{ background: d.fill }} />
                <span className="capitalize truncate">{d.name}</span>
                <span className="ml-auto font-medium">{d.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="admin-card p-5">
          <h2 className="font-display font-semibold mb-4">Revenue — last 6 months</h2>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={monthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(14,24,44,0.10)" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid rgba(14,24,44,0.12)", borderRadius: 12, boxShadow: "0 18px 40px -24px rgba(14,24,44,0.45)", fontSize: 12 }} formatter={(v: any) => fmt(Number(v))} />
                <Bar dataKey="revenue" radius={[6, 6, 0, 0]} fill="#0e182c" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="admin-card p-5">
          <h2 className="font-display font-semibold mb-4">Most Booked Vehicles</h2>
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={byVehicle.slice(0, 6)} layout="vertical" margin={{ left: 80 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(14,24,44,0.10)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={140} />
                <Tooltip contentStyle={{ background: "#ffffff", border: "1px solid rgba(14,24,44,0.12)", borderRadius: 12, boxShadow: "0 18px 40px -24px rgba(14,24,44,0.45)", fontSize: 12 }} />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} fill="#0e182c" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <ListCard title="Top Pickup Locations" icon={MapPin} items={topPickups} />
        <ListCard title="Top Dropoff Locations" icon={MapPin} items={topDropoffs} />
        <div className="admin-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display font-semibold">Recent Bookings</h2>
            <Link to="/cabs-booking-pannel/bookings" className="text-xs text-primary hover:underline">View all →</Link>
          </div>
          <div className="divide-y divide-border">
            {recentBookings.length === 0 && <p className="text-sm text-muted-foreground py-4">No bookings yet.</p>}
            {recentBookings.map((b: any) => (
              <div key={b.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{b.customer_name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{b.booking_ref} · {b.vehicle_type}</p>
                </div>
                <StatusBadge status={b.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ListCard({ title, icon: Icon, items }: { title: string; icon: any; items: { name: string; count: number }[] }) {
  return (
    <div className="admin-card p-5">
      <h2 className="font-display font-semibold mb-3 flex items-center gap-2"><Icon className="size-4 text-primary" /> {title}</h2>
      <div className="space-y-2">
        {items.length === 0 && <p className="text-sm text-muted-foreground">No data yet.</p>}
        {items.map(item => (
          <div key={item.name} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate flex-1">{item.name}</span>
            <span className="text-xs font-semibold text-primary tabular-nums">{item.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
