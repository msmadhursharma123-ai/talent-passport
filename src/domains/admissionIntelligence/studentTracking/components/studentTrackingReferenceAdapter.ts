/**
 * Read-only counselling reference adapter. Values are transcribed from the supplied
 * Student Portal screenshots; they are NOT applicant records and are not joined across
 * screenshots because the source images do not expose stable chapter/topic foreign keys.
 * Never import authenticated Student Portal repositories from this adapter.
 */
export type ChapterViewRow = { subject:string; chapter:string; topics:number; subtopics:number; understanding:number|null; asked:number; resolved:number; pending:number; closure:number };
export type SignalViewRow = { label:string; count:number; status:"attention"|"partial"|"clear" };
export const referenceMeta = { label:"REFERENCE VIEW · NOT LIVE APPLICANT DATA", source:"Supplied Student Portal screenshots", reportedChapters:17, visibleChapterRows:13, omittedChapterRows:4, crossScreenshotForeignKeysAvailable:false } as const;
export const learningReference = { periodDays:30, understanding:70, fully:50, partial:40, needsAttention:10, responses:10, consistency:90, subjects:[{subject:"Science",score:50},{subject:"English",score:70},{subject:"Mathematics",score:100},{subject:"Social Science",score:100}], attention:[{subject:"English",concepts:["velocity of sound","what braille mean by together","what is shine","What is the meaning of staying as a pack"],signals:4},{subject:"Science",concepts:["diagram of cornea","what is chlorophyll","what is h2o?"],signals:3}] } as const;
export const chapterReference: ChapterViewRow[] = [
{subject:"English",chapter:"Fit Body, Fit Mind, Fit Nation",topics:2,subtopics:5,understanding:null,asked:0,resolved:0,pending:0,closure:0},
{subject:"English",chapter:"Hekko",topics:2,subtopics:9,understanding:75,asked:1,resolved:0,pending:1,closure:0},
{subject:"English",chapter:"One Thing at a Time",topics:1,subtopics:3,understanding:100,asked:2,resolved:2,pending:0,closure:100},
{subject:"English",chapter:"The Lagori Champions",topics:1,subtopics:3,understanding:null,asked:0,resolved:0,pending:0,closure:0},
{subject:"English",chapter:"The Tinkling Bells",topics:1,subtopics:3,understanding:50,asked:2,resolved:1,pending:1,closure:50},
{subject:"English",chapter:"Together We Can",topics:1,subtopics:3,understanding:50,asked:2,resolved:0,pending:2,closure:0},
{subject:"Hindi",chapter:"Hamara Aahaar",topics:1,subtopics:3,understanding:null,asked:0,resolved:0,pending:0,closure:0},
{subject:"Mathematics",chapter:"Fun with Symmetry",topics:1,subtopics:3,understanding:100,asked:1,resolved:1,pending:0,closure:100},
{subject:"Science",chapter:"human eye",topics:1,subtopics:3,understanding:50,asked:2,resolved:1,pending:1,closure:50},
{subject:"Science",chapter:"Irrigation",topics:1,subtopics:3,understanding:null,asked:0,resolved:0,pending:0,closure:0},
{subject:"Science",chapter:"Respiration",topics:1,subtopics:3,understanding:null,asked:0,resolved:0,pending:0,closure:0},
{subject:"Science",chapter:"sunlight",topics:1,subtopics:3,understanding:0,asked:2,resolved:0,pending:2,closure:0},
{subject:"Science",chapter:"World of water",topics:1,subtopics:3,understanding:100,asked:0,resolved:0,pending:0,closure:0}
];
export const topicReference: SignalViewRow[] = [
{label:"Hello Braille · English",count:1,status:"partial"},{label:"Importance of cornea · Science",count:1,status:"partial"},{label:"photosynthesis · Science",count:1,status:"attention"},{label:"sound of bells · English",count:1,status:"partial"},{label:"League · English",count:1,status:"clear"},{label:"Sizes of stars · English",count:1,status:"clear"},{label:"What does motion mean · Social Science",count:1,status:"clear"},{label:"extinct countries · Science",count:1,status:"clear"},{label:"symmetry and its types · Mathematics",count:1,status:"clear"}
];
export type SubtopicSignal = { label:string; count:number };
// The supplied chart uses a 0–2 axis and shows each listed subtopic at 1.
// Keep the raw count and chart maximum explicit so the bar length is numeric,
// not a decorative full-width fill.
export const subtopicReference: readonly SubtopicSignal[] = [
{label:"What is the meaning of staying as a pack · English",count:1},
{label:"diagram of cornea · Science",count:1},
{label:"velocity of sound · English",count:1},
{label:"what braille mean by together · English",count:1},
{label:"what is chlorophyll · Science",count:1},
{label:"what is h2o? · Science",count:1},
{label:"what is shine · English",count:1}
] as const;
export const subtopicChartMaximum = 2;


/**
 * Illustrative-only chart values for the School Admin counselling showcase.
 * These are not copied from a student record and must never be presented as
 * an applicant's actual doubt ages or weekly understanding history.
 */
export const illustrativeDoubtWaiting = [
  { label: "0–7 days", count: 3 },
  { label: "8–30 days", count: 5 },
  { label: "31–90 days", count: 2 },
  { label: "90+ days", count: 1 },
  { label: "Date needs review", count: 1 },
] as const;

export const illustrativeUnderstandingTrend = [
  { week: "Week 1", complete: 5, partial: 3, notUnderstood: 2 },
  { week: "Week 2", complete: 6, partial: 2, notUnderstood: 2 },
  { week: "Week 3", complete: 7, partial: 2, notUnderstood: 1 },
  { week: "Week 4", complete: 6, partial: 3, notUnderstood: 1 },
  { week: "Week 5", complete: 8, partial: 1, notUnderstood: 1 },
] as const;
