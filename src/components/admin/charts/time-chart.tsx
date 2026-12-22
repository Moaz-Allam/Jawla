"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatTick, formatValue, type ValueFormat } from "./format";

// Admin dashboard plan: change over time on one axis. Lines (2px, a 10% wash under the first
// series) or stacked columns (24px at most, 4px rounded tops, a 2px surface gap between segments).
// The legend and the table view sit outside, in ChartCard; this draws the plot and its tooltip.

export type TimePoint = { bucket: string; label: string; values: Record<string, number> };
export type TimeSeries = { key: string; label: string; color: string };

type TooltipEntry = { dataKey?: string | number; value?: number | string };

function TooltipBox({
  active,
  payload,
  label,
  series,
  format,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: string;
  series: TimeSeries[];
  format: ValueFormat;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-control border border-ink-muted/20 bg-surface px-3 py-2 text-small shadow-card">
      <p className="mb-1 font-semibold text-ink">{label}</p>
      <ul className="flex flex-col gap-0.5">
        {series.map((item) => {
          const entry = payload.find((p) => p.dataKey === item.key);
          return (
            <li key={item.key} className="flex items-center gap-2 text-ink">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-full"
                style={{ background: item.color }}
              />
              <span className="text-ink-muted">{item.label}</span>
              <span className="ms-auto font-semibold tabular-nums">
                {formatValue(Number(entry?.value ?? 0), format)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function TimeChart({
  data,
  series,
  format,
  kind = "line",
  height = 260,
  label,
}: {
  data: TimePoint[];
  series: TimeSeries[];
  format: ValueFormat;
  kind?: "line" | "stacked";
  height?: number;
  /** The chart's accessible name. */
  label: string;
}) {
  const rows = data.map((point) => ({ label: point.label, ...point.values }));
  const highest = Math.max(
    0,
    ...data.map((point) =>
      kind === "stacked"
        ? series.reduce((sum, s) => sum + (point.values[s.key] ?? 0), 0)
        : Math.max(...series.map((s) => point.values[s.key] ?? 0)),
    ),
  );
  // An empty period still draws its frame: a fixed scale (EGP 1,000, 4 bookings, or 100%) so the
  // axis reads 0 and up, with the line flat at zero, instead of repeating "EGP 0" down the side.
  const emptyTop = format === "egp" ? 100_000 : format === "percent" ? 1 : 4;
  const max = highest === 0 ? emptyTop : Math.max(1, highest);
  const axis = {
    stroke: "var(--color-chart-axis)",
    tick: { fill: "var(--color-ink-muted)", fontSize: 12 },
    tickLine: false,
  } as const;
  const tooltip = (
    <Tooltip
      cursor={
        kind === "line"
          ? { stroke: "var(--color-chart-axis)", strokeWidth: 1 }
          : { fill: "var(--color-chart-grid)", opacity: 0.5 }
      }
      content={(props) => (
        <TooltipBox
          active={props.active}
          payload={props.payload as readonly TooltipEntry[] | undefined}
          label={String(props.label ?? "")}
          series={series}
          format={format}
        />
      )}
    />
  );
  const yAxis = (
    <YAxis
      {...axis}
      axisLine={false}
      width={format === "egp" ? 84 : 44}
      allowDecimals={false}
      domain={highest === 0 ? [0, emptyTop] : [0, "auto"]}
      tickFormatter={(value: number) => formatTick(value, format, max)}
    />
  );
  const grid = <CartesianGrid vertical={false} stroke="var(--color-chart-grid)" />;
  const xAxis = <XAxis dataKey="label" {...axis} minTickGap={16} />;

  return (
    <div role="img" aria-label={label} style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        {kind === "stacked" ? (
          <BarChart
            data={rows}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            barCategoryGap="20%"
          >
            {grid}
            {xAxis}
            {yAxis}
            {tooltip}
            {series.map((item, index) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                name={item.label}
                stackId="stack"
                fill={item.color}
                maxBarSize={24}
                stroke="var(--color-surface)"
                strokeWidth={index === 0 ? 0 : 2}
                radius={index === series.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        ) : (
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            {grid}
            {xAxis}
            {yAxis}
            {tooltip}
            {series[0] && (
              <Area
                dataKey={series[0].key}
                fill={series[0].color}
                fillOpacity={0.1}
                stroke="none"
                isAnimationActive={false}
                legendType="none"
                tooltipType="none"
                activeDot={false}
              />
            )}
            {series.map((item) => (
              <Line
                key={item.key}
                dataKey={item.key}
                name={item.label}
                type="monotone"
                stroke={item.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: "var(--color-surface)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
