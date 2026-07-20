import { useEffect, useState } from "react";
import { formatPatientName } from "./patientName";

type PatientSummary = {
  id: string;
  displayName: string;
  ssn?: string;
  phone?: string;
  gender?: string;
  birthDate?: string;
};

type FhirBundle = fhir4.Bundle<fhir4.Patient>;

interface PatientListProps {
  onPatientClick?: (patientId: string) => void;
}

function formatSsn(ssn?: string) {
  if (!ssn) return "-";
  const digits = ssn.replace(/\D/g, "");
  return digits.length > 4 ? `***-**-${digits.slice(-4)}` : ssn;
}

function formatGender(gender?: string) {
  if (!gender) return "Unknown";
  return gender.charAt(0).toUpperCase() + gender.slice(1);
}

export function PatientList({ onPatientClick }: PatientListProps) {
  const [patients, setPatients] = useState<PatientSummary[]>([]);
  const [searchName, setSearchName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function fetchPatients() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch("/fhir/Patient", {
          method: "GET",
          signal: controller.signal,
          headers: {
            Accept: "application/fhir+json, application/json",
          },
        });

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`FHIR fetch failed: ${response.status} ${response.statusText} ${text}`);
        }

        const data = (await response.json()) as FhirBundle;
        const entries = (data.entry ?? []).filter(
          (entry): entry is fhir4.BundleEntry<fhir4.Patient> => Boolean(entry?.resource),
        );

        const patientsFromBundle = entries
          .map(entry => {
            const resource = entry.resource;
            if (!resource) return null;

            const id = resource.id ?? "";
            if (!id) return null;

            const ssn = Array.isArray(resource.identifier)
              ? resource.identifier
                  .map(identifier =>
                    identifier.system === "http://hl7.org/fhir/sid/us-ssn" ? identifier.value : undefined,
                  )
                  .filter(Boolean)
                  .join(", ")
              : undefined;

            const phone = Array.isArray(resource.telecom)
              ? resource.telecom
                  .filter((contact: any) => contact.system === "phone" && contact.value)
                  .map((contact: any) => contact.value)
                  .shift()
              : undefined;

            return {
              id,
              displayName: formatPatientName(resource),
              ssn,
              phone,
              gender: resource.gender,
              birthDate: resource.birthDate,
            };
          })
          .filter(Boolean) as PatientSummary[];

        setPatients(patientsFromBundle);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }

        if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("Unknown error fetching patients");
        }
      } finally {
        setLoading(false);
      }
    }

    fetchPatients();

    return () => {
      controller.abort();
    };
  }, []);

  return (
    <section className="mt-10 mx-auto w-full max-w-full rounded-3xl border border-[#fbf0df]/20 bg-[#111111]/80 p-6 shadow-xl shadow-[#00000070] backdrop-blur-xl">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="mx-auto text-center lg:mx-0 lg:text-left">
          <h2 className="text-2xl font-semibold text-slate-300">Patient List</h2>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="text-sm text-slate-300">
            Search by name
            <input
              type="search"
              value={searchName}
              onChange={event => setSearchName(event.target.value)}
              placeholder="Enter patient name"
              className="mt-2 block w-full min-w-[220px] rounded-2xl border border-[#fbf0df]/20 bg-[#0f172a] px-3 py-2 text-sm text-white outline-none transition focus:border-[#fbf0df] focus:ring-2 focus:ring-[#fbf0df]/30 sm:mt-0"
            />
          </label>

        </div>
      </div>

      {error ? (
        <div className="rounded-2xl bg-red-500/10 p-4 text-sm text-red-200">{error}</div>
      ) : null}

      <div className="overflow-x-auto rounded-3xl border border-[#fbf0df]/10 bg-[#121212] p-4">
        {loading ? (
          <div className="text-slate-300">Loading patients from FHIR...</div>
        ) : patients.length === 0 ? (
          <div className="text-slate-300">No patients found.</div>
        ) : (
          <table className="min-w-full border-collapse text-left text-base">
            <thead>
              <tr className="border-b border-[#fbf0df]/20 text-slate-400">
                <th className="px-4 py-3 text-lg font-semibold">Name</th>
                <th className="px-4 py-3 text-lg font-semibold">Gender</th>
                <th className="px-4 py-3 text-lg font-semibold">Birth date</th>
                <th className="px-4 py-3 text-lg font-semibold">Phone</th>
                <th className="px-4 py-3 text-lg font-semibold">SSN</th>
                <th className="px-4 py-3 text-lg font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {patients
                .filter(patient =>
                  searchName
                    ? patient.displayName.toLowerCase().includes(searchName.trim().toLowerCase())
                    : true,
                )
                .map(patient => (
                  <tr key={patient.id} className="border-b border-[#fbf0df]/10 hover:bg-[#272727]">
                    <td className="px-4 py-3 align-top text-[#f8fafc]">
                      {patient.displayName}
                    </td>
                    <td className="px-4 py-3 align-top text-[#f8fafc]">{formatGender(patient.gender)}</td>
                    <td className="px-4 py-3 align-top text-[#f8fafc]">{patient.birthDate ?? "Unknown"}</td>
                    <td className="px-4 py-3 align-top text-[#f8fafc]">{patient.phone ?? "-"}</td>
                    <td className="px-4 py-3 align-top text-[#f8fafc]">{formatSsn(patient.ssn)}</td>
                    <td className="px-4 py-3 align-top text-[#f8fafc]">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => onPatientClick?.(patient.id)}
                          className="rounded-full border border-blue-500 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-200 transition hover:bg-blue-500/20"
                        >
                          View
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>

    </section>
  );
}
