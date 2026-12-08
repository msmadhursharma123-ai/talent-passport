export const SCHOLARSHIP_CLASSES = ["1st","2nd","3rd","4th","5th","6th","7th","8th","9th","10th","11th","12th"] as const;
export const SCHOLARSHIP_FEE_FIELDS = [
  "one_time_registration_fee","admission_fee","annual_tuition_fee","caution_money",
  "annual_development_fee","transport_fee","meal_fee","books_uniform_fee","specialized_activity_fee","coupon_benefit"
] as const;
export type ScholarshipFeeField = typeof SCHOLARSHIP_FEE_FIELDS[number];
export interface ScholarshipFeeRow {
  class_label: string;
  one_time_registration_fee: number; admission_fee: number; annual_tuition_fee: number; caution_money: number;
  annual_development_fee: number; transport_fee: number; meal_fee: number; books_uniform_fee: number;
  specialized_activity_fee: number; coupon_benefit: number;
}
export interface ScholarshipApplicant { applicant_uuid:string; student_name:string; admission_class:string; age:number; created_at:string; }
export interface ScholarshipSchedule {
  schedule_uuid:string; start_month:number; start_year:number; end_month:number; end_year:number;
  total_months:number; schedule_version:number; rows:ScholarshipFeeRow[];
}
export interface ScholarshipPreview {
  applicant_uuid:string; student_name:string; admission_class:string; coupon_uuid:string; coupon_code:string;
  schedule_uuid:string; schedule_version:number; start_month:number; start_year:number; end_month:number; end_year:number;
  total_months:number; fees:Omit<ScholarshipFeeRow,"class_label">; gross_total:number; coupon_benefit:number; net_total:number; monthly_breakup:number;
}
export interface ScholarshipFeeReport { fee_report_uuid:string; applicant_uuid:string; created_at:string; report_snapshot:any; }
