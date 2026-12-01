"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export interface SeriesChartData {
  title: string;
  kind: "line" | "bar";
  unit: string | null;
  series: { id: string; title: string; note?: string }[];
  points: Record<string, string | number | null>[];
}

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];

/** Strip the "(Seas) " / "(Unadj) " prefix BLS puts on titles, keeping the SA flag short. */
function shortTitle(title: string, id: string) {
  const sa = id.startsWith("LNS") ? "SA" : "NSA";
  return `${title.replace(/^\((Seas|Unadj)\)\s*/i, "")} (${sa})`;
}

export function SeriesChart({ data }: { data: SeriesChartData }) {
  const config: ChartConfig = Object.fromEntries(
    data.series.map((s, i) => [s.id, { label: shortTitle(s.title || s.id, s.id), color: COLORS[i % COLORS.length] }]),
  );
  const notes = data.series.filter((s) => s.note);
  const ChartImpl = data.kind === "bar" ? BarChart : LineChart;

  return (
    <figure className="not-prose my-3 w-full rounded-lg border bg-card p-4">
      <figcaption className="mb-3">
        <div className="text-sm font-medium">{data.title}</div>
        <div className="text-xs text-muted-foreground">
          {data.series.map((s) => s.id).join(", ")}
          {data.unit ? ` · ${data.unit}` : ""} · Source: BLS CPS
        </div>
      </figcaption>
      {data.points.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data for this range.</p>
      ) : (
        <ChartContainer config={config} className="aspect-auto h-72 w-full">
          <ChartImpl data={data.points} margin={{ left: 4, right: 12, top: 4 }} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={32} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} width={48} domain={["auto", "auto"]} />
            <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
            {data.series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
            {data.series.map((s) =>
              data.kind === "bar" ? (
                <Bar key={s.id} dataKey={s.id} fill={`var(--color-${s.id})`} radius={2} />
              ) : (
                <Line
                  key={s.id}
                  dataKey={s.id}
                  type="monotone"
                  stroke={`var(--color-${s.id})`}
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ),
            )}
          </ChartImpl>
        </ChartContainer>
      )}
      {notes.length > 0 && (
        <ul className="mt-2 text-xs text-muted-foreground">
          {notes.map((s) => (
            <li key={s.id}>{s.note}</li>
          ))}
        </ul>
      )}
    </figure>
  );
}
