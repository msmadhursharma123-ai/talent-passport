export type ReferralActorType = "student" | "teacher";
export type ReferralRelationship = "family" | "friend";

export interface SchoolReferralInput {
  referrerType: ReferralActorType;
  relationship: ReferralRelationship;
  referredStudentName: string;
  currentClass: string;
  currentSchool: string;
  fatherName: string;
  fatherContact: string;
  motherName: string;
  motherContact: string;
  reasons: string[];
}

export interface SchoolReferralRow {
  referral_uuid: string;
  submission_key?: string;
  school_uuid: string;
  referrer_type: ReferralActorType;
  referrer_name: string;
  referrer_class: string | null;
  relationship: ReferralRelationship;
  referred_student_name: string;
  current_class: string;
  current_school: string;
  father_name: string;
  father_contact: string;
  mother_name: string;
  mother_contact: string;
  reasons: string[];
  created_at: string;
}

export const REFERRAL_CLASSES = ["LKG", "UKG", ...Array.from({ length: 12 }, (_, i) => String(i + 1))];

export const REFERRAL_REASONS = [
  "Personalised attention which is missing currently",
  "Better transport facility",
  "Better academics",
  "Better co-curricular activities",
  "Better discipline and learning environment",
  "Stronger communication with parents",
  "More individual support for students",
  "Better sports and extracurricular opportunities",
  "Overall personality and skill development",
  "Other school facilities and opportunities",
];


/** A referral submitted by the currently authenticated student or teacher. */
export interface SchoolReferralHistoryRow {
  referral_uuid: string;
  relationship: ReferralRelationship;
  referred_student_name: string;
  current_class: string;
  current_school: string;
  father_name: string;
  father_contact: string;
  mother_name: string;
  mother_contact: string;
  reasons: string[];
  created_at: string;
}

export interface SchoolReferralHistoryCursor {
  createdAt: string;
  referralUuid: string;
}

export interface SchoolReferralHistoryPage {
  rows: SchoolReferralHistoryRow[];
  nextCursor: SchoolReferralHistoryCursor | null;
}
