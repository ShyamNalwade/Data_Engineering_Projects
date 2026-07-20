import { describe, expect, test } from "bun:test";
import { buildVitalCharts, getVisibleAxisTicks, sortDetailEntries } from "./PatientDetails";

describe("buildVitalCharts", () => {
  test("groups single-value vitals into separate charts", () => {
    const charts = buildVitalCharts([
      {
        resource: {
          resourceType: "Observation",
          id: "obs-weight",
          status: "final",
          code: { text: "Body Weight" },
          valueQuantity: { value: 75, unit: "kg" },
          effectiveDateTime: "2024-01-01T00:00:00Z",
          category: [{ coding: [{ code: "vital-signs", display: "Vital Signs" }] }],
        },
      },
      {
        resource: {
          resourceType: "Observation",
          id: "obs-heart",
          status: "final",
          code: { text: "Heart Rate" },
          valueQuantity: { value: 82, unit: "/min" },
          effectiveDateTime: "2024-01-02T00:00:00Z",
          category: [{ coding: [{ code: "vital-signs", display: "Vital Signs" }] }],
        },
      },
    ] as any);

    const chartTitles = charts.map(chart => chart.title);
    expect(chartTitles).toContain("Body weight");
    expect(chartTitles).toContain("Heart rate");
    expect(charts.find(chart => chart.title === "Body weight")?.series[0].points[0].value).toBe(75);
  });

  test("builds a blood pressure chart from component observations", () => {
    const charts = buildVitalCharts([
      {
        resource: {
          resourceType: "Observation",
          id: "obs-bp",
          status: "final",
          code: { text: "Blood Pressure" },
          component: [
            {
              code: { coding: [{ code: "8480-6" }], text: "Systolic" },
              valueQuantity: { value: 120, unit: "mmHg" },
            },
            {
              code: { coding: [{ code: "8462-4" }], text: "Diastolic" },
              valueQuantity: { value: 80, unit: "mmHg" },
            },
          ],
          effectiveDateTime: "2024-01-03T00:00:00Z",
          category: [{ coding: [{ code: "vital-signs", display: "Vital Signs" }] }],
        },
      },
    ] as any);

    const bloodPressureChart = charts.find(chart => chart.title === "Blood pressure");
    expect(bloodPressureChart).toBeDefined();
    expect(bloodPressureChart?.series).toHaveLength(2);
    expect(bloodPressureChart?.series[0].label).toBe("Systolic");
    expect(bloodPressureChart?.series[1].label).toBe("Diastolic");
  });

  test("limits the number of visible axis labels to keep them readable", () => {
    const points = Array.from({ length: 10 }, (_, index) => ({
      label: `Point ${index + 1}`,
      value: index,
      date: `2024-01-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
    }));

    const ticks = getVisibleAxisTicks(points);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks[0].index).toBe(0);
    expect(ticks[ticks.length - 1].index).toBe(points.length - 1);
  });
});

describe("sortDetailEntries", () => {
  const entries = [
    {
      resource: {
        resourceType: "Observation",
        id: "older",
        code: { text: "Body Weight" },
        valueQuantity: { value: 75, unit: "kg" },
        status: "final",
        effectiveDateTime: "2024-01-01T00:00:00Z",
      },
    },
    {
      resource: {
        resourceType: "Observation",
        id: "newer",
        code: { text: "Heart Rate" },
        valueQuantity: { value: 82, unit: "/min" },
        status: "preliminary",
        effectiveDateTime: "2025-01-01T00:00:00Z",
      },
    },
  ] as any;

  test("sorts detail rows by date in descending order", () => {
    expect(sortDetailEntries(entries, "date", "desc").map(entry => entry.resource?.id)).toEqual(["newer", "older"]);
  });

  test("sorts detail rows by name in ascending order", () => {
    expect(sortDetailEntries(entries, "name", "asc").map(entry => entry.resource?.id)).toEqual(["older", "newer"]);
  });
});
