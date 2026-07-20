import { describe, expect, test } from "bun:test";
import { formatPatientName, getPatientNameParts } from "./patientName";

describe("FHIR patient names", () => {
  test("maps given and family values to first, middle, and last names", () => {
    const patient = {
      name: [{ use: "official", given: ["Annemarie794", "Domonique463"], family: "Paucek755" }],
    };

    expect(getPatientNameParts(patient)).toEqual({
      firstName: "Annemarie794",
      middleName: "Domonique463",
      lastName: "Paucek755",
    });
    expect(formatPatientName(patient)).toBe("Annemarie794 Domonique463 Paucek755");
  });

  test("prefers an official name over a maiden name", () => {
    const patient = {
      name: [
        { use: "maiden", given: ["Allene83"], family: "Becker968" },
        { use: "official", given: ["Allene83"], family: "O'Conner199" },
      ],
    };

    expect(formatPatientName(patient)).toBe("Allene83 O'Conner199");
  });
});
