import { describe, expect, test } from "bun:test";
import { evaluateBloodPressure, evaluateDepression, evaluateHba1c, formatHedisDate } from "./HedisMeasures";

function bloodPressureObservation(systolic: number, diastolic: number, date = "2026-01-01") {
  return {
    resourceType: "Observation",
    effectiveDateTime: date,
    code: { coding: [{ system: "http://loinc.org", code: "85354-9", display: "Blood pressure panel" }] },
    component: [
      { code: { coding: [{ code: "8480-6", display: "Systolic blood pressure" }] }, valueQuantity: { value: systolic } },
      { code: { coding: [{ code: "8462-4", display: "Diastolic blood pressure" }] }, valueQuantity: { value: diastolic } },
    ],
  } as any;
}

function scoreObservation(code: string, display: string, value: number, date = "2026-01-01") {
  return {
    resourceType: "Observation",
    effectiveDateTime: date,
    code: { coding: [{ system: "http://loinc.org", code, display }] },
    valueQuantity: { value, unit: "%" },
  } as any;
}

describe("HEDIS measure evaluation", () => {
  test("preserves the calendar date recorded in a FHIR timestamp", () => {
    expect(formatHedisDate("2026-04-19T06:38:53+05:30")).toBe("4/19/2026");
    expect(formatHedisDate("2026-04-19")).toBe("4/19/2026");
  });

  test("blood pressure requires both values to be below their thresholds", () => {
    expect(evaluateBloodPressure([bloodPressureObservation(139, 89)])?.met).toBe(true);
    expect(evaluateBloodPressure([bloodPressureObservation(140, 89)])?.met).toBe(false);
    expect(evaluateBloodPressure([bloodPressureObservation(138, 90)])?.met).toBe(false);
  });

  test("uses the latest qualifying blood pressure", () => {
    const result = evaluateBloodPressure([
      bloodPressureObservation(145, 95, "2025-01-01"),
      bloodPressureObservation(120, 80, "2026-01-01"),
    ]);
    expect(result?.met).toBe(true);
    expect(result?.value).toBe("120/80 mmHg");
  });

  test("HbA1c passes only below 8 percent", () => {
    expect(evaluateHba1c([scoreObservation("4548-4", "Hemoglobin A1c", 7.9)])?.met).toBe(true);
    expect(evaluateHba1c([scoreObservation("4548-4", "Hemoglobin A1c", 8)])?.met).toBe(false);
    expect(evaluateHba1c([scoreObservation("4548-4", "Hemoglobin A1c", 9.1)])?.reason).toContain("poor control");
  });

  test("uses the latest qualifying HbA1c result", () => {
    const result = evaluateHba1c([
      scoreObservation("4548-4", "Hemoglobin A1c", 9.5, "2025-01-01"),
      scoreObservation("4548-4", "Hemoglobin A1c", 7.2, "2026-01-01"),
    ]);
    expect(result?.met).toBe(true);
    expect(result?.value).toBe("7.2%");
    expect(result?.date).toBe("2026-01-01");
  });

  test("PHQ-2 and PHQ-9 normal ranges pass", () => {
    expect(evaluateDepression([scoreObservation("55758-7", "PHQ-2 total score", 2)])?.met).toBe(true);
    expect(evaluateDepression([scoreObservation("55758-7", "PHQ-2 total score", 3)])?.met).toBe(false);
    expect(evaluateDepression([scoreObservation("44261-6", "PHQ-9 total score", 4)])?.met).toBe(true);
    expect(evaluateDepression([scoreObservation("44261-6", "PHQ-9 total score", 5)])?.met).toBe(false);
  });

  test("uses the latest qualifying depression screening result", () => {
    const result = evaluateDepression([
      scoreObservation("55758-7", "PHQ-2 total score", 4, "2025-01-01"),
      scoreObservation("44261-6", "PHQ-9 total score", 3, "2026-01-01"),
    ]);
    expect(result?.met).toBe(true);
    expect(result?.value).toBe("PHQ-9: 3");
    expect(result?.date).toBe("2026-01-01");
  });

  test("does not evaluate observations without a valid date", () => {
    const undated = scoreObservation("4548-4", "Hemoglobin A1c", 9.5);
    delete (undated as any).effectiveDateTime;
    expect(evaluateHba1c([undated])).toBeNull();
  });
});
