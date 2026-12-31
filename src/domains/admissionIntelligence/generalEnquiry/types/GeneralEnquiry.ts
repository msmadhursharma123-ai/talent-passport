export type GeneralEnquiryStatus = "booked" | "visited" | "not_visited" | "denied";
export type GeneralEnquiryClass = "1st" | "2nd" | "3rd" | "4th" | "5th" | "6th" | "7th" | "8th" | "9th" | "10th" | "11th" | "12th";

export interface GeneralEnquiryInput {
  studentName: string;
  currentClass: GeneralEnquiryClass | "";
  fatherName: string;
  fatherNumber: string;
  visitAt: string;
}

export interface GeneralEnquiryRow {
  enquiry_uuid: string;
  school_uuid: string;
  code_no: string;
  submission_key: string;
  student_name: string;
  current_class: GeneralEnquiryClass;
  admission_class: string;
  father_name: string;
  father_number: string;
  visit_at: string;
  status: GeneralEnquiryStatus;
  created_at: string;
  updated_at: string;
}

export interface GeneralEnquiryCursor {
  createdAt: string;
  enquiryUuid: string;
}

export interface GeneralEnquiryPageRequest {
  search: string;
  admissionClass: string;
  status: GeneralEnquiryStatus | "ALL";
  createdFrom: string | null;
  createdBefore: string | null;
  cursor: GeneralEnquiryCursor | null;
  limit?: number;
}

export interface GeneralEnquiryPage {
  rows: GeneralEnquiryRow[];
  nextCursor: GeneralEnquiryCursor | null;
}
