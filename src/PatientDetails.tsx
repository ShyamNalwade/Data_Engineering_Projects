import { useEffect, useState } from "react";
import { formatPatientName, getPatientNameParts } from "./patientName";

type ResourceBundle = fhir4.Bundle<fhir4.Resource>;

type AnyFhirResource = fhir4.Resource & Record<string, any>;

type DetailSortKey = "name" | "value" | "status" | "date";
type SortDirection = "asc" | "desc";

const resourceTypes = [
  "Observation",
  "MedicationRequest",
  "Condition",
  "Procedure",
  "AllergyIntolerance",
  "DiagnosticReport",
  "Encounter",
] as const;

function getNextObservationPageUrl(bundle: ResourceBundle) {
  const nextLink = bundle.link?.find(link => link.relation === "next")?.url;
  if (!nextLink) return null;

  const parsed = new URL(nextLink, window.location.origin);
  const resourceMarker = "/Observation";
  const resourceIndex = parsed.pathname.lastIndexOf(resourceMarker);
  const resourcePath = resourceIndex >= 0
    ? parsed.pathname.slice(resourceIndex)
    : resourceMarker;

  return `/fhir${resourcePath}${parsed.search}`;
}

async function fetchAllObservationPages(initialUrl: string, signal: AbortSignal) {
  const visitedPages = new Set<string>();
  const entries: fhir4.BundleEntry<fhir4.Resource>[] = [];
  let pageUrl: string | null = initialUrl;
  let firstBundle: ResourceBundle | null = null;

  while (pageUrl && !visitedPages.has(pageUrl)) {
    visitedPages.add(pageUrl);
    const response = await fetch(pageUrl, {
      signal,
      headers: { Accept: "application/fhir+json, application/json" },
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`${response.status} ${response.statusText}: ${text}`);
    }

    const bundle = (await response.json()) as ResourceBundle;
    firstBundle ??= bundle;
    entries.push(...(bundle.entry ?? []));
    pageUrl = getNextObservationPageUrl(bundle);
  }

  return {
    ...(firstBundle ?? { resourceType: "Bundle", type: "searchset" }),
    entry: entries,
  } as ResourceBundle;
}

function isVitalSignObservation(resource: AnyFhirResource) {
  if (resource.resourceType !== "Observation") return false;

  const categories = Array.isArray(resource.category) ? resource.category : [];
  return categories.some((category: any) => {
    const coding = Array.isArray(category?.coding) ? category.coding : [];
    return coding.some((entry: any) => {
      const code = (entry?.code || "").toLowerCase();
      const display = (entry?.display || "").toLowerCase();
      return code === "vital-signs" || display.includes("vital");
    });
  });
}

function getObservationValueText(resource: AnyFhirResource) {
  if (resource.resourceType !== "Observation") return "";

  if (Array.isArray(resource.component) && resource.component.length) {
    const renderedComponents = resource.component
      .map((component: any) => {
        const coding = Array.isArray(component?.code?.coding) ? component.code.coding : [];
        const componentCode = coding.find((entry: any) => entry?.code)?.code || component?.code?.text || "";
        const label = componentCode === "8480-6"
          ? "Systolic"
          : componentCode === "8462-4"
            ? "Diastolic"
            : componentCode || "Component";

        const quantity = component?.valueQuantity;
        const value = quantity?.value != null
          ? `${quantity.value}${quantity.unit ? ` ${quantity.unit}` : ""}`
          : component?.valueString || component?.valueCodeableConcept?.text || "";

        return value ? `${label}: ${value}` : label;
      })
      .filter(Boolean);

    return renderedComponents.length ? renderedComponents.join(" | ") : "—";
  }

  const quantity = resource.valueQuantity;
  if (quantity?.value != null) {
    return `${quantity.value}${quantity.unit ? ` ${quantity.unit}` : ""}`;
  }

  return resource.valueString || resource.valueCodeableConcept?.text || "—";
}

function formatDisplay(resource: AnyFhirResource) {
  const type = resource.resourceType;

  const getText = (value: any): string => {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(getText).filter(Boolean).join(", ");
    if (typeof value === "object") {
      if (value && typeof value === "object") {
        if ("text" in value && typeof value.text === "string") return value.text;
        if ("display" in value && typeof value.display === "string") return value.display;
        if ("coding" in value) return getText((value as any).coding);
      }
      return Object.values(value)
        .map(getText)
        .filter(Boolean)
        .join(" ");
    }
    return String(value);
  };

  const codeText = getText(resource.code || resource.medicationCodeableConcept || resource.codeableConcept || resource.code);

  if (type === "Observation") {
    return codeText || "Observation";
  }

  if (type === "MedicationRequest") {
    return codeText || "Medication";
  }

  if (type === "Condition") {
    return codeText || "Condition";
  }

  if (type === "Procedure") {
    return codeText || "Procedure";
  }

  if (type === "AllergyIntolerance") {
    return codeText || "Allergy";
  }

  if (type === "DiagnosticReport") {
    return codeText || "Diagnostic Report";
  }

  if (type === "Encounter") {
    return resource.type ? getText(resource.type) : "Encounter";
  }

  return codeText || resource.id || type;
}

function getDetailResourceDate(resource: AnyFhirResource) {
  return resource.effectiveDateTime
    || resource.effectivePeriod?.start
    || resource.authoredOn
    || resource.recordedDate
    || resource.issued
    || resource.meta?.lastUpdated
    || "";
}

function getDetailSortValue(resource: AnyFhirResource, key: DetailSortKey) {
  if (key === "name") return formatDisplay(resource);
  if (key === "value") return resource.resourceType === "Observation" ? getObservationValueText(resource) : "—";
  if (key === "status") return String(resource.status || "—");
  return getDetailResourceDate(resource);
}

export function sortDetailEntries(
  entries: fhir4.BundleEntry<fhir4.Resource>[],
  key: DetailSortKey,
  direction: SortDirection,
) {
  const multiplier = direction === "asc" ? 1 : -1;
  return entries.slice().sort((leftEntry, rightEntry) => {
    const left = leftEntry.resource as AnyFhirResource | undefined;
    const right = rightEntry.resource as AnyFhirResource | undefined;
    const leftValue = left ? getDetailSortValue(left, key) : "";
    const rightValue = right ? getDetailSortValue(right, key) : "";
    return leftValue.localeCompare(rightValue, undefined, { numeric: true, sensitivity: "base" }) * multiplier;
  });
}

function SortableDetailHeader({
  label,
  sortKey,
  activeSortKey,
  direction,
  onSort,
}: {
  label: string;
  sortKey: DetailSortKey;
  activeSortKey: DetailSortKey;
  direction: SortDirection;
  onSort: (key: DetailSortKey) => void;
}) {
  const isActive = activeSortKey === sortKey;
  const indicator = isActive ? (direction === "asc" ? "▲" : "▼") : "↕";

  return (
    <th className="px-3 py-3 font-medium" aria-sort={isActive ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="flex w-full items-center gap-2 text-left transition hover:text-white"
      >
        <span>{label}</span>
        <span className={isActive ? "text-blue-300" : "text-slate-500"} aria-hidden="true">{indicator}</span>
      </button>
    </th>
  );
}

type VitalChartPoint = {
  label: string;
  value: number;
  date: string;
};

type VitalChartSeries = {
  label: string;
  color: string;
  points: VitalChartPoint[];
};

type VitalChart = {
  key: string;
  title: string;
  unit: string;
  series: VitalChartSeries[];
};

function getObservationText(resource: AnyFhirResource) {
  const codeText = resource.code?.text || resource.code?.coding?.[0]?.display || resource.code?.coding?.[0]?.code || "";
  const text = typeof codeText === "string" ? codeText : "";
  return text.trim();
}

function getObservationNumericValue(resource: AnyFhirResource) {
  if (Array.isArray(resource.component) && resource.component.length) {
    return null;
  }

  const quantity = resource.valueQuantity;
  const value = quantity?.value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return { value, unit: quantity?.unit || "" };
  }

  const numberValue = Number(resource.valueString || resource.valueCodeableConcept?.text);
  if (Number.isFinite(numberValue)) {
    return { value: numberValue, unit: "" };
  }

  return null;
}

function getObservationDate(resource: AnyFhirResource) {
  return resource.effectiveDateTime || resource.effectivePeriod?.start || resource.meta?.lastUpdated || "";
}

export function getVisibleAxisTicks(points: VitalChartPoint[]) {
  if (!points.length) return [];

  const orderedPoints = points
    .slice()
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const uniquePoints = orderedPoints.filter((point, index, all) => index === 0 || point.date !== all[index - 1].date);

  if (!uniquePoints.length) return [];

  const maxTicks = 4;
  if (uniquePoints.length <= maxTicks) {
    return uniquePoints.map((point, index) => ({ ...point, index }));
  }

  const tickIndexes = new Set<number>();
  tickIndexes.add(0);
  tickIndexes.add(uniquePoints.length - 1);

  const step = Math.max(1, Math.floor(uniquePoints.length / (maxTicks - 1)));
  for (let index = step; index < uniquePoints.length - 1; index += step) {
    tickIndexes.add(index);
  }

  return Array.from(tickIndexes)
    .sort((a, b) => a - b)
    .map(index => ({ ...uniquePoints[index], index }));
}

function inferVitalChart(resource: AnyFhirResource): VitalChart | null {
  const codeText = getObservationText(resource).toLowerCase();
  const combinedText = `${codeText} ${resource.code?.coding?.map((entry: any) => entry?.display || entry?.code || "").join(" ")}`.toLowerCase();

  const isBloodPressure = /blood pressure|bp/.test(combinedText) || (
    Array.isArray(resource.component) && resource.component.length && resource.component.some((component: any) => {
      const codes = Array.isArray(component?.code?.coding) ? component.code.coding : [];
      return codes.some((entry: any) => entry?.code === "8480-6" || entry?.code === "8462-4");
    })
  );

  if (isBloodPressure) {
    const points = (resource.component ?? [])
      .map((component: any) => {
        const coding = Array.isArray(component?.code?.coding) ? component.code.coding : [];
        const componentCode = coding.find((entry: any) => entry?.code)?.code || component?.code?.text || "";
        const label = componentCode === "8480-6"
          ? "Systolic"
          : componentCode === "8462-4"
            ? "Diastolic"
            : component?.code?.text || "Component";
        const quantity = component?.valueQuantity;
        const value = typeof quantity?.value === "number" && Number.isFinite(quantity.value) ? quantity.value : null;
        return value != null ? { label, value, date: getObservationDate(resource) } : null;
      })
      .filter(Boolean) as VitalChartPoint[];

    const systolic = points.filter(point => point.label === "Systolic");
    const diastolic = points.filter(point => point.label === "Diastolic");

    if (!systolic.length || !diastolic.length) return null;

    return {
      key: "blood-pressure",
      title: "Blood pressure",
      unit: "mmHg",
      series: [
        { label: "Systolic", color: "#60a5fa", points: systolic },
        { label: "Diastolic", color: "#34d399", points: diastolic },
      ],
    };
  }

  const numericValue = getObservationNumericValue(resource);
  if (!numericValue) return null;

  let title = "Vital";
  let key = "vital";

  if (/body weight|weight/.test(combinedText)) {
    title = "Body weight";
    key = "body-weight";
  } else if (/body mass|mass/.test(combinedText)) {
    title = "Body mass";
    key = "body-mass";
  } else if (/heart rate|pulse/.test(combinedText)) {
    title = "Heart rate";
    key = "heart-rate";
  } else if (/body mass index|bmi/.test(combinedText)) {
    title = "BMI";
    key = "bmi";
  } else if (/respiratory rate|respiration|respiratory/.test(combinedText)) {
    title = "Respiratory rate";
    key = "respiratory-rate";
  } else if (/temperature|temp/.test(combinedText)) {
    title = "Temperature";
    key = "temperature";
  } else if (/oxygen saturation|spo2|sao2|o2 sat/.test(combinedText)) {
    title = "Oxygen saturation";
    key = "oxygen-saturation";
  } else if (/pain/.test(combinedText)) {
    title = "Pain";
    key = "pain";
  } else if (resource.code?.text) {
    title = resource.code.text;
    key = resource.code.text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  }

  return {
    key,
    title,
    unit: numericValue.unit || "",
    series: [{ label: title, color: "#f59e0b", points: [{ label: title, value: numericValue.value, date: getObservationDate(resource) }] }],
  };
}

export function buildVitalCharts(entries: Array<{ resource: AnyFhirResource }>): VitalChart[] {
  const charts = new Map<string, VitalChart>();

  entries.forEach(entry => {
    const chart = inferVitalChart(entry.resource);
    if (!chart) return;

    const existing = charts.get(chart.key);
    if (!existing) {
      charts.set(chart.key, chart);
      return;
    }

    chart.series.forEach(series => {
      const currentSeries = existing.series.find(item => item.label === series.label);
      if (!currentSeries) {
        existing.series.push(series);
      } else {
        currentSeries.points.push(...series.points);
      }
    });
  });

  return Array.from(charts.values()).map(chart => ({
    ...chart,
    series: chart.series.map(series => ({
      ...series,
      points: series.points.slice().sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    })),
  })).sort((a, b) => a.title.localeCompare(b.title));
}

function renderVitalChart(chart: VitalChart) {
  const allPoints = chart.series.flatMap(series => series.points);
  if (!allPoints.length) return null;

  const values = allPoints.map(point => point.value);
  const maxValue = Math.max(...values) + Math.max(5, Math.abs(Math.max(...values)) * 0.1);
  const minValue = Math.min(...values) - Math.max(5, Math.abs(Math.min(...values)) * 0.1);

  const timelinePoints = allPoints
    .slice()
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .filter((point, index, all) => index === 0 || point.date !== all[index - 1].date);

  const axisTicks = getVisibleAxisTicks(timelinePoints);

  return (
    <div key={chart.key} className="rounded-3xl border border-[#fbf0df]/10 bg-[#0f172a]/80 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="text-lg font-semibold text-white">{chart.title}</h4>
        <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{chart.unit || "value"}</span>
      </div>
      <div className="relative h-56 overflow-hidden rounded-2xl bg-[#111827]/70 p-3">
        <svg viewBox="0 0 100 120" className="h-full w-full">
          <line x1="10" y1="100" x2="96" y2="100" stroke="#475569" strokeWidth="1" />
          <line x1="10" y1="8" x2="10" y2="100" stroke="#475569" strokeWidth="1" />
          {[0, 25, 50, 75, 100].map(value => {
            const y = 100 - value * 0.92;
            return (
              <g key={`y-${value}`}>
                <line x1="10" y1={y} x2="96" y2={y} stroke="#334155" strokeWidth="0.4" strokeDasharray="2 2" />
                <text x="7" y={y + 0.8} fill="#94a3b8" fontSize="8" textAnchor="end">
                  {Math.round(maxValue - ((value / 100) * (maxValue - minValue)))}
                </text>
              </g>
            );
          })}
          {chart.series.map(series => {
            const points = series.points;
            return points.map((point, index) => {
              const x = 10 + (index / Math.max(1, points.length - 1)) * 86;
              const y = 100 - ((point.value - minValue) / Math.max(1, maxValue - minValue)) * 92;
              const next = points[index + 1];
              if (next) {
                const x2 = 10 + ((index + 1) / Math.max(1, points.length - 1)) * 86;
                const y2 = 100 - ((next.value - minValue) / Math.max(1, maxValue - minValue)) * 92;
                return (
                  <g key={`${series.label}-${point.label}-${index}`}>
                    <line x1={x} y1={y} x2={x2} y2={y2} stroke={series.color} strokeWidth="1.5" />
                    <circle cx={x} cy={y} r="1.7" fill={series.color} />
                  </g>
                );
              }
              return <circle key={`${series.label}-${point.label}-${index}`} cx={x} cy={y} r="1.7" fill={series.color} />;
            });
          })}
          {axisTicks.map(tick => {
            const x = 10 + (tick.index / Math.max(1, timelinePoints.length - 1)) * 86;
            const date = tick.date ? new Date(tick.date) : null;
            const dateLabel = date && !Number.isNaN(date.getTime())
              ? date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
              : `Point ${tick.index + 1}`;
            return (
              <text
                key={`${tick.label}-${tick.index}`}
                x={x}
                y="114"
                fill="#94a3b8"
                fontSize="6"
                textAnchor="middle"
                transform={`rotate(-20 ${x} 114)`}
              >
                {dateLabel}
              </text>
            );
          })}
        </svg>
      </div>
      {chart.series.length > 1 ? (
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-300">
          {chart.series.map(series => (
            <div key={series.label} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: series.color }} />
              <span>{series.label}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PatientDetails({
  patientId,
  onBack,
}: {
  patientId: string;
  onBack: () => void;
}) {
  const [patient, setPatient] = useState<fhir4.Patient | null>(null);
  const [resources, setResources] = useState<Record<string, { bundle?: ResourceBundle; error?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<string>("summary");
  const [observationView, setObservationView] = useState<"charts" | "table">("charts");
  const [detailSort, setDetailSort] = useState<{ key: DetailSortKey; direction: SortDirection }>({
    key: "date",
    direction: "desc",
  });

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;

    async function loadDetails() {
      setLoading(true);
      setError(null);
      setResources({});

      try {
        const patientResponse = await fetch(`/fhir/Patient/${encodeURIComponent(patientId)}`, {
          signal,
          headers: { Accept: "application/fhir+json, application/json" },
        });

        if (!patientResponse.ok) {
          const text = await patientResponse.text();
          throw new Error(`Failed to load patient: ${patientResponse.status} ${patientResponse.statusText} ${text}`);
        }

        const patientData = await patientResponse.json();
        setPatient(patientData);

        const resourcePromises = resourceTypes.map(async type => {
          try {
            if (type === "Observation") {
              const query = `/fhir/Observation?patient=${encodeURIComponent(patientId)}&category=vital-signs&_sort=-date&_count=100`;
              const bundle = await fetchAllObservationPages(query, signal);
              return { type, bundle };
            }

            const query = `/fhir/${type}?patient=${encodeURIComponent(patientId)}&_count=4`;

            const response = await fetch(query, {
              signal,
              headers: { Accept: "application/fhir+json, application/json" },
            });

            if (!response.ok) {
              const text = await response.text();
              return { type, error: `${response.status} ${response.statusText}: ${text}` };
            }

            const bundle = (await response.json()) as ResourceBundle;
            return { type, bundle };
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
              return { type, error: "Request aborted" };
            }
            return { type, error: err instanceof Error ? err.message : String(err) };
          }
        });

        const loadedResources = await Promise.all(resourcePromises);
        const resourceMap = Object.fromEntries(
          loadedResources.map(item => [item.type, { bundle: item.bundle, error: item.error }]),
        );

        setResources(resourceMap);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "Unable to load patient details.");
      } finally {
        setLoading(false);
      }
    }

    loadDetails();

    return () => controller.abort();
  }, [patientId]);

  const activeEntries = (activeTab === "Observation"
    ? (resources[activeTab]?.bundle?.entry ?? []).filter(entry => {
        const resource = entry.resource as AnyFhirResource | undefined;
        return Boolean(resource && isVitalSignObservation(resource));
      })
    : (resources[activeTab]?.bundle?.entry ?? []))
    .slice()
    .sort((a, b) => {
      const left = a.resource as AnyFhirResource | undefined;
      const right = b.resource as AnyFhirResource | undefined;
      const leftName = left ? formatDisplay(left) : "";
      const rightName = right ? formatDisplay(right) : "";
      const leftDate = left ? (left.effectiveDateTime || left.effectivePeriod?.start || left.meta?.lastUpdated || "") : "";
      const rightDate = right ? (right.effectiveDateTime || right.effectivePeriod?.start || right.meta?.lastUpdated || "") : "";

      if (leftName !== rightName) {
        return rightName.localeCompare(leftName);
      }

      return rightDate.localeCompare(leftDate);
    });

  const tableEntries = sortDetailEntries(activeEntries, detailSort.key, detailSort.direction);

  const handleDetailSort = (key: DetailSortKey) => {
    setDetailSort(current => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  return (
    <section className="mt-10 mx-auto w-full max-w-full rounded-3xl border border-[#fbf0df]/20 bg-[#111111]/80 p-6 shadow-xl shadow-[#00000070] backdrop-blur-xl">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="rounded-full border border-[#fbf0df]/20 bg-[#0f172a]/90 px-4 py-2 text-sm text-slate-200 transition hover:bg-[#1f2937]"
          >
            ← Back to patient list
          </button>
        </div>

        <div className="text-center sm:text-right">
          <p className="text-sm uppercase tracking-[0.24em] text-slate-400">Patient details</p>
          <h2 className="text-3xl font-semibold text-white">{patient ? formatPatientName(patient, "Patient") : "Patient details"}</h2>
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl bg-red-500/10 p-4 text-sm text-red-200">{error}</div>
      ) : null}

      {loading ? (
        <div className="rounded-3xl bg-[#121212]/90 p-8 text-center text-slate-300">Loading patient details…</div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="rounded-3xl border border-[#fbf0df]/10 bg-[#121212]/95 p-5">
            <div className="mb-6">
              <h3 className="text-lg font-semibold text-white">Detail Summary</h3>
              <p className="text-sm text-slate-400">Select a section to view</p>
            </div>
            <div className="space-y-3">
              {["summary", ...resourceTypes].map(tabKey => {
                const label = tabKey === "summary" ? "Patient summary" : tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`w-full rounded-3xl px-3 py-3 text-left text-sm font-medium transition ${
                      activeTab === tabKey
                        ? "border border-blue-500 bg-blue-500/10 text-white"
                        : "border border-[#334155] bg-[#0f172a]/80 text-slate-200 hover:border-slate-400"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="space-y-6">
            <div className="rounded-3xl border border-[#fbf0df]/10 bg-[#121212]/95 p-6">
              {activeTab === "summary" ? (
                (() => {
                  const nameParts = getPatientNameParts(patient);
                  return (
                  <>
                    <h3 className="mb-4 text-xl font-semibold text-white">Patient summary</h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="rounded-3xl bg-[#0f172a]/90 p-4">
                        <p className="text-sm text-slate-400">First Name</p>
                        <p className="mt-2 text-lg font-medium text-white">{nameParts.firstName || "Unknown"}</p>
                      </div>
                      <div className="rounded-3xl bg-[#0f172a]/90 p-4">
                        <p className="text-sm text-slate-400">Middle Name</p>
                        <p className="mt-2 text-lg font-medium text-white">{nameParts.middleName || "-"}</p>
                      </div>
                      <div className="rounded-3xl bg-[#0f172a]/90 p-4">
                        <p className="text-sm text-slate-400">Last Name</p>
                        <p className="mt-2 text-lg font-medium text-white">{nameParts.lastName || "-"}</p>
                      </div>
                      <div className="rounded-3xl bg-[#0f172a]/90 p-4">
                        <p className="text-sm text-slate-400">Gender</p>
                        <p className="mt-2 text-lg font-medium text-white">{patient?.gender ?? "Unknown"}</p>
                      </div>
                      <div className="rounded-3xl bg-[#0f172a]/90 p-4">
                        <p className="text-sm text-slate-400">Birth date</p>
                        <p className="mt-2 text-lg font-medium text-white">{patient?.birthDate ?? "Unknown"}</p>
                      </div>
                    </div>
                  </>
                  );
                })()
              ) : (
                  <>
                    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-xl font-semibold text-white">{activeTab}</h3>
                        <p className="text-sm text-slate-400">
                          {resources[activeTab]?.bundle?.total !== undefined
                            ? `${resources[activeTab].bundle.total} found`
                            : "Resource details"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {activeTab === "Observation" ? (
                          <label className="flex items-center gap-2 rounded-full border border-[#fbf0df]/10 bg-[#0f172a]/80 px-3 py-2 text-sm text-slate-300">
                            <span className="text-xs uppercase tracking-[0.2em] text-slate-400">View</span>
                            <select
                              value={observationView}
                              onChange={event => setObservationView(event.target.value as "charts" | "table")}
                              className="bg-transparent text-sm text-white outline-none"
                            >
                              <option value="charts" className="bg-[#111827] text-white">Line charts</option>
                              <option value="table" className="bg-[#111827] text-white">Table</option>
                            </select>
                          </label>
                        ) : null}
                      </div>
                    </div>
                    {resources[activeTab]?.error ? (
                      <p className="text-sm text-red-200">{resources[activeTab]?.error}</p>
                    ) : !activeEntries.length ? (
                      <p className="text-sm text-slate-400">No vital signs returned for this patient.</p>
                    ) : (
                      <>
                        {activeTab === "Observation" && observationView === "charts" ? (() => {
                          const vitalCharts = buildVitalCharts(activeEntries);
                          if (!vitalCharts.length) {
                            return <p className="text-sm text-slate-400">No chart data available for this patient.</p>;
                          }

                          return (
                            <div className="mb-6 grid gap-4 xl:grid-cols-2">
                              {vitalCharts.map(chart => renderVitalChart(chart))}
                            </div>
                          );
                        })() : null}

                        {activeTab === "Observation" && observationView === "table" ? (
                          <div className="overflow-hidden rounded-2xl border border-[#fbf0df]/10">
                            <table className="min-w-full divide-y divide-[#fbf0df]/10 text-sm">
                              <thead className="bg-[#0f172a]/90 text-left text-slate-300">
                                <tr>
                                  <SortableDetailHeader label="Name" sortKey="name" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Value" sortKey="value" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Status" sortKey="status" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Date" sortKey="date" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#fbf0df]/10 bg-[#111827]/80 text-slate-200">
                                {tableEntries.map((entry, index) => {
                                  const resource = entry.resource;
                                  if (!resource) return null;
                                  const itemKey = resource.id ?? `${activeTab}-${index}`;
                                  const displayValue = formatDisplay(resource);
                                  const effectiveDate = getDetailResourceDate(resource as AnyFhirResource);
                                  const valueCell = resource.resourceType === "Observation" ? getObservationValueText(resource) : "—";
                                  const statusCell = resource.status || "—";

                                  return (
                                    <tr key={itemKey} className="align-top">
                                      <td className="px-3 py-3 font-medium text-white">{displayValue}</td>
                                      <td className="px-3 py-3 text-slate-300">{valueCell}</td>
                                      <td className="px-3 py-3 text-slate-400">{statusCell}</td>
                                      <td className="px-3 py-3 text-slate-400">{effectiveDate}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ) : null}

                        {activeTab !== "Observation" ? (
                          <div className="overflow-hidden rounded-2xl border border-[#fbf0df]/10">
                            <table className="min-w-full divide-y divide-[#fbf0df]/10 text-sm">
                              <thead className="bg-[#0f172a]/90 text-left text-slate-300">
                                <tr>
                                  <SortableDetailHeader label="Name" sortKey="name" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Value" sortKey="value" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Status" sortKey="status" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                  <SortableDetailHeader label="Date" sortKey="date" activeSortKey={detailSort.key} direction={detailSort.direction} onSort={handleDetailSort} />
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#fbf0df]/10 bg-[#111827]/80 text-slate-200">
                                {tableEntries.map((entry, index) => {
                                  const resource = entry.resource;
                                  if (!resource) return null;
                                  const itemKey = resource.id ?? `${activeTab}-${index}`;
                                  const displayValue = formatDisplay(resource);
                                  const effectiveDate = getDetailResourceDate(resource as AnyFhirResource);
                                  const valueCell = resource.resourceType === "Observation" ? getObservationValueText(resource) : "—";
                                  const statusCell = resource.status || "—";

                                  return (
                                    <tr key={itemKey} className="align-top">
                                      <td className="px-3 py-3 font-medium text-white">{displayValue}</td>
                                      <td className="px-3 py-3 text-slate-300">{valueCell}</td>
                                      <td className="px-3 py-3 text-slate-400">{statusCell}</td>
                                      <td className="px-3 py-3 text-slate-400">{effectiveDate}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        ) : null}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </main>
        </div>
      )}
    </section>
  );
}
