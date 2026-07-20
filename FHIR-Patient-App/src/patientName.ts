type FhirNameLike = {
  use?: string;
  given?: readonly string[];
  family?: string;
  text?: string;
};

type PatientWithName = {
  name?: readonly FhirNameLike[];
};

export type PatientNameParts = {
  firstName: string;
  middleName: string;
  lastName: string;
};

function getPreferredName(patient: PatientWithName | null | undefined) {
  const names = Array.isArray(patient?.name) ? patient.name : [];
  return names.find(name => name.use === "official")
    ?? names.find(name => name.use === "usual")
    ?? names.find(name => name.use !== "maiden" && name.use !== "old")
    ?? names[0];
}

export function getPatientNameParts(patient: PatientWithName | null | undefined): PatientNameParts {
  const name = getPreferredName(patient);
  const given = Array.isArray(name?.given)
    ? name.given.map(value => value.trim()).filter(Boolean)
    : [];

  return {
    firstName: given[0] ?? "",
    middleName: given.slice(1).join(" "),
    lastName: name?.family?.trim() ?? "",
  };
}

export function formatPatientName(patient: PatientWithName | null | undefined, fallback = "Unknown patient") {
  const parts = getPatientNameParts(patient);
  const structuredName = [parts.firstName, parts.middleName, parts.lastName].filter(Boolean).join(" ");
  return structuredName || getPreferredName(patient)?.text?.trim() || fallback;
}
