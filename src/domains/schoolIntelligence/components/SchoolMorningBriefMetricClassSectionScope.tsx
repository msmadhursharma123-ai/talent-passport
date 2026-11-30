import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { SchoolMorningBriefRawData } from "../repository/SchoolMorningBriefRepository";
import type { SchoolMorningBriefClassroomDetail } from "../types/SchoolMorningBriefModels";
import { calculateUnweightedAveragePercentage } from "../../learningAnalytics/canonical/LearningAnalyticsCanonicalService";

export const SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION = "__ALL_CLASS_SECTIONS__";

export interface SchoolMorningBriefClassSectionOption {
  className: string;
  sectionName: string;
}

function clean(value: unknown) {
  return String(value ?? "").trim();
}

export function schoolMorningBriefClassSectionKey(className: unknown, sectionName: unknown) {
  return JSON.stringify([clean(className).toLowerCase(), clean(sectionName).toLowerCase()]);
}

function sortOptions(a: SchoolMorningBriefClassSectionOption, b: SchoolMorningBriefClassSectionOption) {
  return (
    a.className.localeCompare(b.className, undefined, { numeric: true, sensitivity: "base" }) ||
    a.sectionName.localeCompare(b.sectionName, undefined, { numeric: true, sensitivity: "base" })
  );
}

/**
 * Builds the selector from the already-loaded Morning Brief raw snapshot.
 * No database read is performed here. Students and assignments are both
 * considered so a valid school class/section does not disappear merely
 * because yesterday had no metric detail for it.
 */
export function collectSchoolMorningBriefClassSections(
  rawData: SchoolMorningBriefRawData,
  classrooms: SchoolMorningBriefClassroomDetail[] = [],
): SchoolMorningBriefClassSectionOption[] {
  const map = new Map<string, SchoolMorningBriefClassSectionOption>();

  const add = (className: unknown, sectionName: unknown) => {
    const classValue = clean(className);
    const sectionValue = clean(sectionName);
    if (!classValue || !sectionValue) return;
    const key = schoolMorningBriefClassSectionKey(classValue, sectionValue);
    if (!map.has(key)) map.set(key, { className: classValue, sectionName: sectionValue });
  };

  rawData.students.forEach((student: any) => add(student.class_name, student.section_name));
  rawData.assignments.forEach((assignment: any) => add(assignment.class_name, assignment.section_name));
  classrooms.forEach(classroom => add(classroom.className, classroom.sectionName));

  return Array.from(map.values()).sort(sortOptions);
}

export function projectSchoolMorningBriefClassroomsByClassSection(
  classrooms: SchoolMorningBriefClassroomDetail[],
  selectedClassSection: string,
): SchoolMorningBriefClassroomDetail[] {
  if (selectedClassSection === SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION) return classrooms;
  return classrooms.filter(classroom =>
    schoolMorningBriefClassSectionKey(classroom.className, classroom.sectionName) === selectedClassSection,
  );
}


export function projectSchoolMorningBriefMetricValueByClassSection(
  classrooms: SchoolMorningBriefClassroomDetail[],
  metric: "health" | "understanding" | "partial" | "didntUnderstand" | "doubt" | "closure",
  selectedClassSection: string,
): number | null {
  const filtered = projectSchoolMorningBriefClassroomsByClassSection(classrooms, selectedClassSection);
  if (filtered.length === 0) return null;
  const values = filtered.flatMap(classroom =>
    classroom.assignmentDetails.map(assignment =>
      metric === "health"
        ? assignment.learningHealth
        : metric === "understanding"
          ? assignment.understandingRate
          : metric === "partial"
            ? assignment.partialRate
            : metric === "didntUnderstand"
              ? assignment.didntUnderstandRate
              : metric === "doubt"
                ? assignment.doubtRate
                : assignment.doubtClosureRate,
    ),
  );
  return calculateUnweightedAveragePercentage(values);
}

export function SchoolMorningBriefMetricClassSectionScope({
  rawData,
  classrooms,
  children,
}: {
  rawData: SchoolMorningBriefRawData;
  classrooms: SchoolMorningBriefClassroomDetail[];
  children: (scope: {
    classrooms: SchoolMorningBriefClassroomDetail[];
    selectedClassSection: string;
    selectedClassSectionLabel: string;
  }) => ReactNode;
}) {
  const [selectedClassSection, setSelectedClassSection] = useState(SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION);

  const options = useMemo(
    () => collectSchoolMorningBriefClassSections(rawData, classrooms),
    [rawData, classrooms],
  );

  const effectiveSelectedClassSection = useMemo(() => {
    if (selectedClassSection === SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION) {
      return SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION;
    }

    return options.some(
      option => schoolMorningBriefClassSectionKey(option.className, option.sectionName) === selectedClassSection,
    )
      ? selectedClassSection
      : SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION;
  }, [options, selectedClassSection]);

  const filteredClassrooms = useMemo(
    () => projectSchoolMorningBriefClassroomsByClassSection(classrooms, effectiveSelectedClassSection),
    [classrooms, effectiveSelectedClassSection],
  );

  useEffect(() => {
    setSelectedClassSection(SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION);
  }, [rawData, classrooms]);

  const selectedOption = options.find(
    option => schoolMorningBriefClassSectionKey(option.className, option.sectionName) === effectiveSelectedClassSection,
  );
  const selectedClassSectionLabel = selectedOption
    ? `Class ${selectedOption.className} · Section ${selectedOption.sectionName}`
    : "All Classes & Sections";

  return (
    <>
      <div className="school-morning-detail-scope-filter">
        <div className="school-morning-detail-scope-filter-copy">
          <strong>Class &amp; Section</strong>
          <span>Show this metric's existing detail for one class and section.</span>
        </div>
        <select
          className="school-morning-detail-scope-select"
          aria-label="Filter School Morning Brief detail by class and section"
          value={effectiveSelectedClassSection}
          onChange={event => setSelectedClassSection(event.target.value)}
        >
          <option value={SCHOOL_MORNING_BRIEF_ALL_CLASS_SECTION}>All Classes &amp; Sections</option>
          {options.map(option => {
            const key = schoolMorningBriefClassSectionKey(option.className, option.sectionName);
            return (
              <option key={key} value={key}>
                Class {option.className} · Section {option.sectionName}
              </option>
            );
          })}
        </select>
      </div>

      {children({
        classrooms: filteredClassrooms,
        selectedClassSection: effectiveSelectedClassSection,
        selectedClassSectionLabel,
      })}
    </>
  );
}
