import React, { memo, useMemo } from "react";
import { View, Text } from "react-native";
import { CartesianChart, Line } from "victory-native";
import { Rect, useFont } from "react-native-skia";
import { Reading } from "@/types";
import { WINDOW_MS } from "@/functions";

const LOW = 70;
const HIGH = 180;
const BREAK_MS = 15 * 60 * 1000; // a gap longer than this breaks the line

type Point = { t: number; glucose: number | null };

function toPoints(readings: Reading[]): Point[] {
  const out: Point[] = [];
  let prevT = 0;
  for (const r of readings) {
    const t = Date.parse(r.timestamp);
    // Don't draw a line across a data gap (sensor off, signal loss): it would imply values that were never measured
    if (prevT && t - prevT > BREAK_MS)
      out.push({ t: prevT + 1, glucose: null });
    out.push({ t, glucose: r.glucoseLevel });
    prevT = t;
  }
  return out;
}

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function GlucoseChartBase({ readings }: { readings: Reading[] }) {
  const font = useFont(require("@/assets/fonts/CENTURY.ttf"), 11);

  const { data, domain } = useMemo(() => {
    const data = toPoints(readings);
    const end = readings.length
      ? Date.parse(readings[readings.length - 1].timestamp)
      : Date.now();
    const max = Math.max(250, ...readings.map((r) => r.glucoseLevel + 20));
    return {
      data,
      domain: {
        x: [end - WINDOW_MS, end] as [number, number],
        y: [40, max] as [number, number],
      },
    };
  }, [readings]);

  if (!readings.length) return <Text>No readings in the last 24 hours</Text>;

  return (
    <View style={{ height: 260 }}>
      <CartesianChart
        data={data}
        xKey="t"
        yKeys={["glucose"]}
        domain={domain}
        axisOptions={{
          font,
          labelColor: "#fff",
          tickCount: { x: 5, y: 5 },
          formatXLabel: (v) => fmtTime(Number(v)),
          formatYLabel: (v) => String(Math.round(Number(v))),
          lineColor: "#E0E0E0",
        }}
      >
        {({ points, chartBounds, yScale }) => {
          const top = yScale(HIGH);
          const bottom = yScale(LOW);
          return (
            <>
              {/* target range band */}
              <Rect
                x={chartBounds.left}
                y={top}
                width={chartBounds.right - chartBounds.left}
                height={bottom - top}
                color="rgba(46,125,50,0.12)"
              />
              <Line
                points={points.glucose}
                color="#2F6EBA"
                strokeWidth={2.5}
                curveType="linear" // "natural" can overshoot and show values that never occurred
              />
            </>
          );
        }}
      </CartesianChart>
    </View>
  );
}

// Re-renders only when the readings array identity changes (i.e. a new reading was merged)
export const GlucoseChart = memo(GlucoseChartBase);
