"use client";

import type { ActivityReport } from "@kaspilo/shared";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Button, Card, DataState } from "@/components/ui";
import { fetchActivityReport } from "@/lib/admin-api";
import { percent } from "@/lib/analytics";
import { useAsync } from "@/lib/use-async";

import { axis, tooltip, useChartColors } from "./chart";

/** Definitions, the same words as docs/spec.md "Analytics" → Activity. */
const STATUSES = [
  { key: "active", label: "Active", hint: "Opened the app in the last 7 days" },
  { key: "fading", label: "Fading", hint: "Last open 8–30 days ago" },
  { key: "inactive", label: "Inactive", hint: "Last open more than 30 days ago" },
  { key: "never_started", label: "Never started", hint: "Has access, no transaction saved yet" },
] as const;

type Month = ActivityReport["months"][number];

const monthLabel = (month: string) =>
  new Date(`${month}T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });

/**
 * Activity (owner 2026-12-04): users by status today, per month over the last year,
 * monthly churn and month cohorts. Numbers only; the history is kept forever.
 */
export function ActivityBlock() {
  const report = useAsync(() => fetchActivityReport(12), "activity-12");
  const data = report.data;
  return (
    <Card
      title="Activity"
      action={
        <Button variant="ghost" className="h-11" disabled={!data} onClick={() => data && downloadActivityCsv(data)}>
          Download CSV
        </Button>
      }>
      <DataState
        loading={report.loading && !data}
        error={report.error}
        empty={false}
        emptyText=""
        onRetry={report.reload}
      />
      {data && (
        <div className="space-y-8">
          <Today report={data} />
          <MonthsChart months={data.months} />
          <MonthsTable months={data.months} />
          <Cohorts cohorts={data.cohorts} />
        </div>
      )}
    </Card>
  );
}

function Today({ report }: { report: ActivityReport }) {
  const total = STATUSES.reduce((a, s) => a + report.today[s.key], 0);
  return (
    <div>
      <p className="mb-3 text-sm text-text-muted">
        Today: {total} users with access. Each is in exactly one status (never started is checked first).
      </p>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {STATUSES.map((s) => (
          <div key={s.key} className="rounded-xl border border-border p-4">
            <p className="text-sm text-text-muted">{s.label}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums">{report.today[s.key]}</p>
            <p className="mt-1 text-xs text-text-muted">
              {percent(report.today[s.key], total) ?? 0}% · {s.hint}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function MonthsChart({ months }: { months: Month[] }) {
  const c = useChartColors();
  const colors = { active: c.primary, fading: c.accent, inactive: c.muted, never_started: c.border };
  const points = months.map((m) => ({ ...m, label: monthLabel(m.month) + (m.partial ? "*" : "") }));
  return (
    <div>
      <p className="mb-2 text-sm font-medium">Users by status at the end of each month</p>
      <div className="h-64" role="img" aria-label="Active, fading, inactive and never started users per month">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid stroke={c.border} vertical={false} />
            <XAxis dataKey="label" tick={axis(c)} tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} tick={axis(c)} tickLine={false} axisLine={false} />
            <Tooltip {...tooltip} cursor={{ fill: c.surfaceMuted }} />
            <Legend
              iconType="square"
              iconSize={10}
              wrapperStyle={{ fontSize: 12 }}
              // Label text in the muted text color: the light "never started" fill is unreadable as text.
              formatter={(value) => <span style={{ color: c.muted }}>{value}</span>}
            />
            {STATUSES.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId="s"
                fill={colors[s.key]}
                maxBarSize={36}
                radius={i === STATUSES.length - 1 ? [4, 4, 0, 0] : undefined}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-xs text-text-muted">* this month: today&apos;s numbers so far.</p>
    </div>
  );
}

function MonthsTable({ months }: { months: Month[] }) {
  const num = (n: number | null | undefined) =>
    n === null || n === undefined ? <span className="text-text-muted">—</span> : n;
  return (
    <div>
      <p className="mb-2 text-sm font-medium">Month by month</p>
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border text-text-muted">
              <th className="py-2 text-start font-medium">Month</th>
              {STATUSES.map((s) => (
                <th key={s.key} className="py-2 text-center font-medium">
                  {s.label}
                </th>
              ))}
              <th className="py-2 text-center font-medium">MAU</th>
              <th className="py-2 text-center font-medium">Churn</th>
            </tr>
          </thead>
          <tbody>
            {[...months].reverse().map((m) => {
              const churn = m.base ? percent(m.churned ?? 0, m.base) : null;
              return (
                <tr key={m.month} className="border-b border-border last:border-0">
                  <td className="py-2">
                    {monthLabel(m.month)}
                    {m.partial && <span className="ms-1 text-xs text-text-muted">(so far)</span>}
                  </td>
                  {STATUSES.map((s) => (
                    <td key={s.key} className="py-2 text-center tabular-nums">
                      {num(m[s.key])}
                    </td>
                  ))}
                  <td className="py-2 text-center tabular-nums">{num(m.mau)}</td>
                  <td className="py-2 text-center tabular-nums">
                    {churn === null ? (
                      <span className="text-text-muted">—</span>
                    ) : (
                      <>
                        <span className="font-semibold">{churn}%</span>
                        <span className="block text-xs text-text-muted">
                          {m.churned} of {m.base}
                        </span>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        Churn: of the users who opened the app the month before, the share who did not open it this month.
      </p>
    </div>
  );
}

function Cohorts({ cohorts }: { cohorts: ActivityReport["cohorts"] }) {
  const cell = (n: number | null, of: number) => {
    if (n === null) return <span className="text-text-muted">—</span>;
    return (
      <>
        <span className="font-semibold">{percent(n, of) ?? 0}%</span>
        <span className="block text-xs text-text-muted">
          {n} of {of}
        </span>
      </>
    );
  };
  return (
    <div>
      <p className="mb-2 text-sm font-medium">Retention by month of first entry</p>
      {cohorts.length === 0 ? (
        <p className="text-sm text-text-muted">No one had a first app entry in the last 13 months.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-[460px] text-sm">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 text-start font-medium">Month</th>
                <th className="py-2 text-center font-medium">Users</th>
                <th className="py-2 text-center font-medium">1 month</th>
                <th className="py-2 text-center font-medium">3 months</th>
                <th className="py-2 text-center font-medium">6 months</th>
                <th className="py-2 text-center font-medium">12 months</th>
              </tr>
            </thead>
            <tbody>
              {cohorts.map((c) => (
                <tr key={c.month} className="border-b border-border last:border-0">
                  <td className="py-2">{monthLabel(c.month)}</td>
                  <td className="py-2 text-center tabular-nums">{c.users}</td>
                  <td className="py-2 text-center tabular-nums">{cell(c.m1, c.users)}</td>
                  <td className="py-2 text-center tabular-nums">{cell(c.m3, c.users)}</td>
                  <td className="py-2 text-center tabular-nums">{cell(c.m6, c.users)}</td>
                  <td className="py-2 text-center tabular-nums">{cell(c.m12, c.users)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-1 text-xs text-text-muted">
        Share who opened the app 1, 3, 6 or 12 calendar months later. Shown once that month has ended.
      </p>
    </div>
  );
}

/** Monthly numbers only, no user ids. */
function downloadActivityCsv(report: ActivityReport) {
  const header = ["month", "active", "fading", "inactive", "never_started", "mau", "active_prev_month", "churned", "partial"];
  const rows = report.months.map((m) =>
    [m.month, m.active, m.fading, m.inactive, m.never_started, m.mau, m.base, m.churned, m.partial ? "yes" : ""]
      .map((v) => (v === null || v === undefined ? "" : String(v)))
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...rows].join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `kaspilo-activity-${report.today.day}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
