import { useEffect, useMemo, useState } from "react";
import { formatPatientName, getPatientNameParts } from "./patientName";

type AnyFhirResource = fhir4.Resource & Record<string, any>;
type ResourceBundle = fhir4.Bundle<fhir4.Resource>;

type PatientSummary = {
  id: string;
  firstName: string;
  middleName: string;
  lastName: string;
  displayName: string;
};

export type MeasureEvaluation = {
  met: boolean;
  value: string;
  reason: string;
  date: string;
};

type PatientEvaluation = {
  patient: PatientSummary;
  result: MeasureEvaluation;
};

interface HedisMeasuresProps {
  onPatientClick?: (patientId: string) => void;
}

const BLOOD_PRESSURE_CODES = new Set(["85354-9", "55284-4"]);
const SYSTOLIC_CODE = "8480-6";
const DIASTOLIC_CODE = "8462-4";
const HBA1C_CODES = new Set(["4548-4", "17856-6", "59261-8", "62388-4"]);
const PHQ2_CODES = new Set(["55758-7"]);
const PHQ9_CODES = new Set(["44249-1", "44261-6"]);

function getNextPageUrl(bundle: ResourceBundle, resourceType: string) {
  const nextLink = bundle.link?.find(link => link.relation === "next")?.url;
  if (!nextLink) return null;

  const parsed = new URL(nextLink, window.location.origin);
  const resourceMarker = `/${resourceType}`;
  const resourceIndex = parsed.pathname.lastIndexOf(resourceMarker);
  const resourcePath = resourceIndex >= 0
    ? parsed.pathname.slice(resourceIndex)
    : resourceMarker;

  return `/fhir${resourcePath}${parsed.search}`;
}

async function fetchAllFhirResources(
  resourceType: "Patient" | "Observation",
  query: string,
  signal: AbortSignal,
) {
  const resources: AnyFhirResource[] = [];
  const visitedPages = new Set<string>();
  let pageUrl: string | null = `/fhir/${resourceType}?${query}`;

  while (pageUrl && !visitedPages.has(pageUrl)) {
    visitedPages.add(pageUrl);
    const response = await fetch(pageUrl, {
      signal,
      headers: { Accept: "application/fhir+json, application/json" },
    });

    if (!response.ok) {
      throw new Error(`Unable to load ${resourceType.toLowerCase()} data (${response.status})`);
    }

    const bundle = (await response.json()) as ResourceBundle;
    resources.push(
      ...(bundle.entry ?? [])
        .map(entry => entry.resource as AnyFhirResource | undefined)
        .filter((resource): resource is AnyFhirResource => resource?.resourceType === resourceType),
    );
    pageUrl = getNextPageUrl(bundle, resourceType);
  }

  return resources;
}

function getCodings(value: any) {
  return Array.isArray(value?.coding) ? value.coding : [];
}

function getCodeText(value: any) {
  return [
    value?.text,
    ...getCodings(value).flatMap((coding: any) => [coding?.code, coding?.display]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function hasCode(value: any, codes: Set<string>) {
  return getCodings(value).some((coding: any) => codes.has(String(coding?.code ?? "")));
}

function getNumericValue(value: any): number | null {
  const candidates = [
    value?.valueQuantity?.value,
    value?.valueInteger,
    value?.valueDecimal,
    value?.valueString,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    if (typeof candidate === "string") {
      const match = candidate.match(/-?\d+(?:\.\d+)?/);
      const parsed = match ? Number(match[0]) : Number.NaN;
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return null;
}

function getObservationDate(observation: AnyFhirResource) {
  return observation.effectiveDateTime
    || observation.effectivePeriod?.end
    || observation.effectivePeriod?.start
    || observation.issued
    || observation.meta?.lastUpdated
    || "";
}

function dateTimestamp(observation: AnyFhirResource): number | null {
  const timestamp = new Date(getObservationDate(observation)).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function newestFirst(observations: AnyFhirResource[]) {
  return observations
    .filter(observation => dateTimestamp(observation) !== null)
    .sort((a, b) => (dateTimestamp(b) ?? 0) - (dateTimestamp(a) ?? 0));
}

export function formatHedisDate(date: string) {
  if (!date) return "Date unavailable";

  // FHIR effectiveDateTime includes the timezone where the clinical event was
  // recorded. Preserve that calendar date instead of converting it to the
  // browser timezone, which can move the display to the previous/next day.
  const fhirDate = date.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/);
  if (fhirDate) {
    const [, year, month, day] = fhirDate;
    return `${Number(month)}/${Number(day)}/${year}`;
  }

  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString();
}

function isBloodPressureObservation(observation: AnyFhirResource) {
  if (hasCode(observation.code, BLOOD_PRESSURE_CODES)) return true;
  if (/blood pressure|\bbp\b/.test(getCodeText(observation.code))) return true;

  const componentCodes = new Set(
    (observation.component ?? []).flatMap((component: any) =>
      getCodings(component?.code).map((coding: any) => String(coding?.code ?? "")),
    ),
  );
  return componentCodes.has(SYSTOLIC_CODE) && componentCodes.has(DIASTOLIC_CODE);
}

function getBloodPressure(observation: AnyFhirResource) {
  let systolic: number | null = null;
  let diastolic: number | null = null;

  for (const component of observation.component ?? []) {
    const codeText = getCodeText(component?.code);
    if (hasCode(component?.code, new Set([SYSTOLIC_CODE])) || /systolic/.test(codeText)) {
      systolic = getNumericValue(component);
    }
    if (hasCode(component?.code, new Set([DIASTOLIC_CODE])) || /diastolic/.test(codeText)) {
      diastolic = getNumericValue(component);
    }
  }

  if (systolic == null || diastolic == null) return null;
  return { systolic, diastolic };
}

export function evaluateBloodPressure(observations: AnyFhirResource[]): MeasureEvaluation | null {
  for (const observation of newestFirst(observations.filter(isBloodPressureObservation))) {
    const bloodPressure = getBloodPressure(observation);
    if (!bloodPressure) continue;

    const systolicMet = bloodPressure.systolic < 140;
    const diastolicMet = bloodPressure.diastolic < 90;
    const reason = systolicMet && diastolicMet
      ? "Systolic is below 140 and diastolic is below 90"
      : !systolicMet && !diastolicMet
        ? "Systolic is not below 140 and diastolic is not below 90"
        : !systolicMet
          ? "Systolic is not below 140"
          : "Diastolic is not below 90";

    return {
      met: systolicMet && diastolicMet,
      value: `${bloodPressure.systolic}/${bloodPressure.diastolic} mmHg`,
      reason,
      date: getObservationDate(observation),
    };
  }

  return null;
}

function isHba1cObservation(observation: AnyFhirResource) {
  return hasCode(observation.code, HBA1C_CODES)
    || /hba1c|hemoglobin a1c|glycated hemoglobin/.test(getCodeText(observation.code));
}

export function evaluateHba1c(observations: AnyFhirResource[]): MeasureEvaluation | null {
  for (const observation of newestFirst(observations.filter(isHba1cObservation))) {
    const value = getNumericValue(observation);
    if (value == null) continue;

    return {
      met: value < 8,
      value: `${value}%`,
      reason: value < 8
        ? "HbA1c is below 8.0%"
        : value > 9
          ? "HbA1c is above 9.0% (poor control)"
          : "HbA1c is not below the 8.0% control target",
      date: getObservationDate(observation),
    };
  }

  return null;
}

type DepressionScreen = "PHQ-2" | "PHQ-9";

function getDepressionScreen(observation: AnyFhirResource): DepressionScreen | null {
  const codeText = getCodeText(observation.code);
  if (hasCode(observation.code, PHQ9_CODES) || /phq[- ]?9|patient health questionnaire 9/.test(codeText)) {
    return "PHQ-9";
  }
  if (hasCode(observation.code, PHQ2_CODES) || /phq[- ]?2|patient health questionnaire 2/.test(codeText)) {
    return "PHQ-2";
  }
  return null;
}

function phq9Severity(score: number) {
  if (score <= 4) return "Minimal depression";
  if (score <= 9) return "Mild depression";
  if (score <= 14) return "Moderate depression";
  if (score <= 19) return "Moderately severe depression";
  return "Severe depression";
}

export function evaluateDepression(observations: AnyFhirResource[]): MeasureEvaluation | null {
  const candidates = newestFirst(observations.filter(observation => getDepressionScreen(observation) !== null));

  for (const observation of candidates) {
    const screen = getDepressionScreen(observation);
    const score = getNumericValue(observation);
    if (!screen || score == null) continue;

    if (screen === "PHQ-2") {
      return {
        met: score <= 2,
        value: `PHQ-2: ${score}`,
        reason: score <= 2
          ? "Negative screen"
          : "Positive screen; administer PHQ-9 or another validated assessment",
        date: getObservationDate(observation),
      };
    }

    const normalizedScore = Math.max(0, Math.min(score, 27));
    return {
      met: normalizedScore <= 4,
      value: `PHQ-9: ${score}`,
      reason: phq9Severity(normalizedScore),
      date: getObservationDate(observation),
    };
  }

  return null;
}

function getPatientReferenceId(observation: AnyFhirResource) {
  const reference = String(observation.subject?.reference ?? "");
  const match = reference.match(/(?:^|\/)Patient\/([^/]+)$/i);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function MeasureCard({
  title,
  criteria,
  patients,
  onPatientClick,
}: {
  title: string;
  criteria: string;
  patients: PatientEvaluation[];
  onPatientClick?: (patientId: string) => void;
}) {
  return (
    <article className="overflow-hidden rounded-3xl border border-[#fbf0df]/15 bg-[#111111]/90 shadow-xl shadow-black/30">
      <div className="border-b border-[#fbf0df]/10 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-white">{title}</h2>
            <p className="mt-2 text-sm text-slate-400">{criteria}</p>
          </div>
          <span className="w-fit rounded-full bg-red-500/15 px-3 py-1 text-sm font-semibold text-red-200">
            {patients.length} flagged
          </span>
        </div>
      </div>

      {patients.length === 0 ? (
        <div className="p-6 text-sm text-emerald-300">All patients with available data meet this measure.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-black/20 text-slate-400">
              <tr>
                <th className="px-5 py-3 font-semibold">Name</th>
                <th className="px-5 py-3 font-semibold">Latest result</th>
                <th className="px-5 py-3 font-semibold">Reason</th>
                <th className="px-5 py-3 font-semibold">Date</th>
              </tr>
            </thead>
            <tbody>
              {patients.map(({ patient, result }) => (
                <tr key={patient.id} className="border-t border-[#fbf0df]/10 text-slate-200 hover:bg-white/[0.03]">
                  <td className="whitespace-nowrap px-5 py-4">
                    {onPatientClick ? (
                      <button
                        type="button"
                        onClick={() => onPatientClick(patient.id)}
                        className="font-semibold text-blue-300 underline-offset-2 hover:text-blue-200 hover:underline"
                      >
                        {patient.displayName}
                      </button>
                    ) : patient.displayName}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 font-medium text-red-200">{result.value}</td>
                  <td className="min-w-72 px-5 py-4">{result.reason}</td>
                  <td className="whitespace-nowrap px-5 py-4 text-slate-400">{formatHedisDate(result.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

export function HedisMeasures({ onPatientClick }: HedisMeasuresProps) {
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [observations, setObservations] = useState<AnyFhirResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadMeasures() {
      setLoading(true);
      setError(null);

      try {
        const codeQuery = (codes: Set<string>) =>
          `code=${encodeURIComponent(Array.from(codes).join(","))}&_count=1000`;

        const [patientResources, bloodPressureObservations, hba1cObservations, depressionObservations] = await Promise.all([
          fetchAllFhirResources("Patient", "_count=1000", controller.signal),
          fetchAllFhirResources("Observation", codeQuery(BLOOD_PRESSURE_CODES), controller.signal),
          fetchAllFhirResources("Observation", codeQuery(HBA1C_CODES), controller.signal),
          fetchAllFhirResources(
            "Observation",
            codeQuery(new Set([...PHQ2_CODES, ...PHQ9_CODES])),
            controller.signal,
          ),
        ]);

        const loadedPatients = patientResources
          .filter(resource => Boolean(resource.id))
          .map(resource => ({
            id: resource.id as string,
            ...getPatientNameParts(resource),
            displayName: formatPatientName(resource),
          }))
          .sort((a, b) => {
            const lastNameComparison = a.lastName.localeCompare(b.lastName);
            return lastNameComparison || a.firstName.localeCompare(b.firstName);
          });

        const loadedObservations = [
          ...bloodPressureObservations,
          ...hba1cObservations,
          ...depressionObservations,
        ];

        setPatients(loadedPatients);
        setObservations(loadedObservations);
      } catch (loadError) {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load HEDIS measure data");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadMeasures();
    return () => controller.abort();
  }, []);

  const evaluations = useMemo(() => {
    const observationsByPatient = new Map<string, AnyFhirResource[]>();
    observations.forEach(observation => {
      const patientId = getPatientReferenceId(observation);
      if (!patientId) return;
      const patientObservations = observationsByPatient.get(patientId) ?? [];
      patientObservations.push(observation);
      observationsByPatient.set(patientId, patientObservations);
    });

    const evaluate = (
      evaluator: (patientObservations: AnyFhirResource[]) => MeasureEvaluation | null,
    ): PatientEvaluation[] => patients.flatMap(patient => {
      const result = evaluator(observationsByPatient.get(patient.id) ?? []);
      return result && !result.met ? [{ patient, result }] : [];
    });

    return {
      bloodPressure: evaluate(evaluateBloodPressure),
      hba1c: evaluate(evaluateHba1c),
      depression: evaluate(evaluateDepression),
    };
  }, [observations, patients]);

  return (
    <main className="mx-auto mt-8 w-full max-w-[1500px] px-4 pb-12 sm:px-6">
      <div className="mb-7 text-center">
        <p className="text-sm text-slate-600">Healthcare Effectiveness Data and Information Set.</p>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/20 bg-red-950/90 p-5 text-red-200">{error}</div>
      ) : loading ? (
        <div className="rounded-3xl border border-[#fbf0df]/15 bg-[#111111]/90 p-8 text-center text-slate-300">
          Loading...
        </div>
      ) : patients.length === 0 ? (
        <div className="rounded-3xl border border-[#fbf0df]/15 bg-[#111111]/90 p-8 text-center text-slate-300">
          No patients were found.
        </div>
      ) : (
        <div className="space-y-6">
          <MeasureCard
            title="Blood Pressure Control Measure"
            criteria="Pass: systolic below 140 mmHg and diastolic below 90 mmHg."
            patients={evaluations.bloodPressure}
            onPatientClick={onPatientClick}
          />
          <MeasureCard
            title="HbA1c Diabetes Control Measure"
            criteria="Pass: HbA1c below 8.0%. Above 9.0% indicates poor control."
            patients={evaluations.hba1c}
            onPatientClick={onPatientClick}
          />
          <MeasureCard
            title="Depression Screening Control Measure"
            criteria="Normal: PHQ-2 score 0–2 or PHQ-9 score 0–4. Higher scores are flagged."
            patients={evaluations.depression}
            onPatientClick={onPatientClick}
          />
        </div>
      )}
    </main>
  );
}
