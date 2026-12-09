export type StudentPortalScreenshot = { id: string; title: string; caption: string; fileName: string };
// Add the real, approved captures to public/student-tracking-screenshots/.
// Keep these file names unchanged or update this manifest and the gallery together.
export const studentPortalScreenshots: StudentPortalScreenshot[] = [
  { id: "daily-lecture", title: "Daily lecture list", caption: "Where the student sees the lessons recorded for the day.", fileName: "01-daily-lecture-list.png" },
  { id: "understanding", title: "Understanding feedback", caption: "The student's three understanding choices.", fileName: "02-understanding-feedback.png" },
  { id: "verification", title: "Quick learning question", caption: "A short question that helps check the lesson understanding.", fileName: "03-verification-question.png" },
  { id: "submitted", title: "Feedback submitted", caption: "The completion state after the student submits feedback.", fileName: "04-feedback-submitted.png" },
  { id: "exam-preparation", title: "Exam Preparation", caption: "A real Student Portal view beyond the feedback interaction.", fileName: "05-exam-preparation.png" },
  { id: "credit-wallet", title: "Student Credit Wallet", caption: "The student's credit and activity view.", fileName: "06-student-credit-wallet.png" },
];
