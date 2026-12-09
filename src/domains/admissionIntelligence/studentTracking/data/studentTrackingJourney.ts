import type { JourneyCheckpoint } from "../types/studentTracking.types";

export const traditionalJourney: JourneyCheckpoint[] = [
  { id: 1, title: "Student arrives at school", description: "The school day begins and the student joins the classroom.", tone: "blue" },
  { id: 2, title: "Teacher teaches the lesson", description: "A new concept is explained to the class.", tone: "blue" },
  { id: 3, title: "Homework is communicated", description: "The student receives work to practise after school.", tone: "blue" },
  { id: 4, title: "Student returns home", description: "The classroom session is over for the day.", tone: "blue" },
  { id: 5, title: "Self-study begins", description: "The student revisits the topic independently.", tone: "gold" },
  { id: 6, title: "Homework gets completed", description: "The task may be completed, but completion alone does not show understanding.", tone: "gold" },
  { id: 7, title: "Tuition or revision", description: "Additional practice may happen outside school.", tone: "gold" },
  { id: 8, title: "The student goes to sleep", description: "The school day has ended without a structured understanding check.", tone: "gold" },
  { id: 9, title: "The next school day begins", description: "The class moves forward to the next day's learning.", tone: "red" },
  { id: 10, title: "The next topic is taught", description: "Teaching continues while yesterday's understanding may remain unknown.", tone: "red" },
  { id: 11, title: "A difficulty stays hidden", description: "A student may hesitate to raise a doubt or may not know what to ask.", tone: "red" },
  { id: 12, title: "Doubts can accumulate", description: "Unresolved concepts may affect later topics.", tone: "red" },
  { id: 13, title: "A chapter-level gap develops", description: "Small gaps can become harder to identify at chapter level.", tone: "red" },
  { id: 14, title: "The unit test or examination", description: "The learning gap may become visible only when the student is assessed.", tone: "red" },
];

export const talentPassportJourney: JourneyCheckpoint[] = [
  { id: 1, title: "Student arrives at school", description: "The school day begins with the student ready to learn.", tone: "blue" },
  { id: 2, title: "Teacher teaches the lesson", description: "The teacher explains the day's concept.", tone: "blue" },
  { id: 3, title: "Homework is communicated", description: "The student knows what to practise after class.", tone: "blue" },
  { id: 4, title: "Student returns home", description: "The student can revisit the lesson at their own pace.", tone: "blue" },
  { id: 5, title: "Daily lecture feedback appears", description: "The student is invited to reflect on the lesson taught that day.", tone: "green" },
  { id: 6, title: "Student selects understanding", description: "The student answers: “How well did you understand today's lesson?”", tone: "green" },
  { id: 7, title: "Quick learning check 1", description: "A short concept check can help validate the student's self-reported understanding.", tone: "green" },
  { id: 8, title: "Quick learning check 2, when needed", description: "Some lessons include another short question when it is needed.", tone: "green" },
  { id: 9, title: "Feedback response", description: "If the answers suggest a different level of understanding, the student can review their response.", tone: "green" },
  { id: 10, title: "Feedback is saved", description: "The student's response and applicable difficulty details are recorded through the existing flow.", tone: "green" },
  { id: 11, title: "Teacher reviews feedback", description: "The teacher can see where a student has reported difficulty.", tone: "green" },
  { id: 12, title: "Teacher addresses the gap", description: "The teacher can use the signal to guide follow-up and clarification.", tone: "green" },
  { id: 13, title: "The next lesson continues", description: "The school has a more timely signal than waiting for the next examination.", tone: "green" },
];
