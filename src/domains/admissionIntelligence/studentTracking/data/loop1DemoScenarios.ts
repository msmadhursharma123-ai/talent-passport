import type { InitialUnderstanding, Loop1Scenario } from "../types/studentTracking.types";
export const initialUnderstandingOptions: { value: InitialUnderstanding; label: string; detail: string }[] = [
  { value: "complete", label: "I completely understood.", detail: "The student reports full understanding." },
  { value: "partial", label: "I partially understood.", detail: "The student reports that some concepts need more clarity." },
  { value: "not-understood", label: "I didn't understand.", detail: "The student reports that the lesson was difficult." },
];
export const demoScenarios: Loop1Scenario[] = [
  { initial: "complete", q1: "correct", q2: "correct" },
  { initial: "complete", q1: "correct", q2: "incorrect" },
  { initial: "complete", q1: "incorrect", q2: "not-asked" },
  { initial: "partial", q1: "correct", q2: "correct" },
  { initial: "partial", q1: "correct", q2: "incorrect" },
  { initial: "partial", q1: "incorrect", q2: "not-asked" },
  { initial: "not-understood", q1: "correct", q2: "correct" },
  { initial: "not-understood", q1: "correct", q2: "incorrect" },
  { initial: "not-understood", q1: "incorrect", q2: "not-asked" },
];
