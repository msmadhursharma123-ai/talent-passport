import React, { useEffect, useRef, useState } from "react";
import { generateScholarshipCoupon, loadScholarshipCoupon, loadScholarshipCouponEligibility } from "../repository/ScholarshipRepository";

export default function ScholarshipCouponPanel({ applicantUuid, exportBusy = false }: { applicantUuid:string; exportBusy?: boolean }) {
  const [coupon,setCoupon] = useState<{coupon_uuid:string;coupon_code:string;created_at:string}|null>(null);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [couponStatusError,setCouponStatusError] = useState("");
  const [loadedApplicantUuid,setLoadedApplicantUuid] = useState("");
  const [eligible,setEligible] = useState(false);
  const [eligibilityLoading,setEligibilityLoading] = useState(true);
  const [eligibilityError,setEligibilityError] = useState("");
  const [statusReload,setStatusReload] = useState(0);
  const applicantRequestRef = useRef(0);

  useEffect(()=>{
    const requestId=++applicantRequestRef.current;
    let active=true;
    setLoading(true);setCoupon(null);setError("");setCouponStatusError("");setBusy(false);
    setLoadedApplicantUuid("");setEligible(false);setEligibilityError("");setEligibilityLoading(true);
    loadScholarshipCoupon(applicantUuid).then(value=>{
      if(active && applicantRequestRef.current===requestId){
        setCoupon(value);setLoadedApplicantUuid(applicantUuid);setCouponStatusError("");
      }
    }).catch(e=>{
      if(active && applicantRequestRef.current===requestId){
        setCoupon(null);setCouponStatusError(e?.message ?? "Unable to check scholarship coupon status.");
        setLoadedApplicantUuid(applicantUuid);
      }
    }).finally(()=>{
      if(active && applicantRequestRef.current===requestId)setLoading(false);
    });
    loadScholarshipCouponEligibility(applicantUuid).then(value=>{
      if(active && applicantRequestRef.current===requestId)setEligible(value);
    }).catch(e=>{
      if(active && applicantRequestRef.current===requestId)setEligibilityError(e?.message ?? "Unable to verify completed report eligibility.");
    }).finally(()=>{
      if(active && applicantRequestRef.current===requestId)setEligibilityLoading(false);
    });
    return ()=>{active=false;};
  },[applicantUuid,statusReload]);

  async function generate(){
    if(busy || coupon || loading || couponStatusError || eligibilityError || !eligible)return;
    const applicantAtStart=applicantUuid;
    const requestId=applicantRequestRef.current;
    setBusy(true);setError("");
    try{
      const result=await generateScholarshipCoupon(applicantAtStart);
      if(!result?.coupon_code)throw new Error("The server did not return a coupon code.");
      if(applicantRequestRef.current===requestId){setCoupon({coupon_uuid:result.coupon_uuid,coupon_code:result.coupon_code,created_at:result.created_at});setLoadedApplicantUuid(applicantAtStart);}
    }catch(e:any){
      if(applicantRequestRef.current===requestId)setError(e?.message ?? "Coupon generation failed. Please retry.");
    }finally{
      if(applicantRequestRef.current===requestId)setBusy(false);
    }
  }

  // Never render a previous applicant's coupon during the render before the effect runs.
  if (loadedApplicantUuid!==applicantUuid) return <section className="scholarship-coupon-report" aria-label="Scholarship coupon"><p className="scholarship-muted">Checking coupon status…</p></section>;
  if (!eligible && !coupon && !eligibilityError && !couponStatusError) {
    return eligibilityLoading ? <span hidden data-report-pdf-pending="true" /> : null;
  }

  return <section className="scholarship-coupon-report" aria-label="Scholarship coupon" data-report-pdf-pending={eligibilityLoading || busy ? "true" : undefined}>
    <div><span className="admission-eyebrow">SCHOLARSHIP REFERENCE</span><h2>Scholarship Coupon</h2><p>A unique code linked permanently to this applicant profile.</p></div>
    {loading ? <p className="scholarship-muted">Checking coupon status…</p> : coupon ? <div className="scholarship-code-display"><span>Generated coupon</span><strong>{coupon.coupon_code}</strong><button type="button" className="admission-secondary" onClick={()=>void navigator.clipboard?.writeText(coupon.coupon_code)} disabled={exportBusy}>Copy code</button></div> : couponStatusError ? <div className="admission-error" role="alert">{couponStatusError}<button type="button" className="admission-secondary" onClick={()=>setStatusReload(value=>value+1)} disabled={loading || busy || exportBusy}>Retry coupon status</button></div> : eligible ? <><p className="scholarship-muted">No coupon has been generated for this student yet. Generate it once and it will remain available in this report.</p><button type="button" className="admission-primary" onClick={generate} disabled={exportBusy || busy || loading || !!eligibilityError || !!couponStatusError}>{busy?"Generating…":"Generate Coupon"}</button></> : <p className="scholarship-muted">Both reports from the same completed Student Health Analysis run are required before a coupon can be generated.</p>}
    {error && <div className="admission-error" role="alert">{error}</div>}{eligibilityError && !coupon && <div className="admission-error" role="alert">{eligibilityError} Coupon generation is disabled until eligibility can be verified.</div>}
  </section>;
}
