export type JourneyCheckpoint = { id: number; title: string; description: string; tag?: string; tone?: "red" | "green" | "blue" | "gold" };
export type InitialUnderstanding = "complete" | "partial" | "not-understood";
export type VerificationAnswer = "correct" | "incorrect";
export type Loop1Scenario = { initial: InitialUnderstanding; q1: VerificationAnswer; q2: VerificationAnswer | "not-asked" };
