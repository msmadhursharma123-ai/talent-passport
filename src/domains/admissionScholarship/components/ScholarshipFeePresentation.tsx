import React from "react";

type FeeItem = { label:string; amount:number; monthlyAmount?:number; tone?: "discount"|"total" };
const money=(value:number)=>`₹${(Number.isFinite(value)?value:0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const DOCUMENTS=[
  "Birth Certificate of the child.",
  "Copy of Aadhaar Card of the child and both the parents.",
  "Original Transfer Certificate from the school last attended.",
  "Copy of Report Card of the last examination school.",
  "3 passport-size colour photographs of the child.",
  "1 passport-size colour photograph of each parent.",
  "Residence Proof.",
  "Parivar Pehchan Patra.",
  "Medical Certificate of the child.",
  "PEN Number & APAAR Number / ID."
];

function splitQuarterly(total:number) {
  const paise=Math.max(0,Math.round((Number(total)||0)*100));
  const each=Math.floor(paise/4), remainder=paise%4;
  return [0,1,2,3].map(i=>(each+(i===3?remainder:0))/100);
}

// Allocate monthly cents with the largest-remainder method. This keeps each
// displayed component at two decimals while guaranteeing that the component
// monthly amounts add up to the authoritative net monthly total.
export function allocateMonthly(items:{amount:number}[],months:number,monthlyTotal:number) {
  if (!Number.isInteger(months) || months<=0) return items.map(()=>0);
  if (items.length===0) return [];
  const base=items.map(item=>{
    const paise=Math.round((Number(item.amount)||0)*100);
    return Math.floor(paise/months);
  });
  const target=Math.round((Number(monthlyTotal)||0)*100);
  let remainder=target-base.reduce((sum,value)=>sum+value,0);
  const fractions=items.map((item,index)=>{
    const paise=Math.round((Number(item.amount)||0)*100);
    return {index,fraction:paise-base[index]*months};
  });
  if (remainder>0) {
    fractions.sort((a,b)=>b.fraction-a.fraction || a.index-b.index);
    for(let i=0;i<remainder;i++) base[fractions[i%fractions.length].index]++;
  } else if (remainder<0) {
    fractions.sort((a,b)=>a.fraction-b.fraction || a.index-b.index);
    for(let i=0;i<Math.abs(remainder);i++) base[fractions[i%fractions.length].index]--;
  }
  return base.map(value=>value/100);
}

export default function ScholarshipFeePresentation({
  items,total,monthlyTotal,months,showDocuments=true
}:{items:FeeItem[];total:number;monthlyTotal:number;months:number;showDocuments?:boolean}) {
  const quarters=splitQuarterly(total);
  const monthlyAmounts=allocateMonthly(items,months,monthlyTotal);
  const due=["By April 10th","By 10th July","By 10th October","By 10th January"];
  return <div className="scholarship-presentation-stack">
    <div className="scholarship-finance-layout">
      <section className="scholarship-finance-card scholarship-fee-card" aria-label="Fee structure">
        <header className="scholarship-finance-card-heading"><span className="scholarship-finance-icon">₹</span><div><span className="scholarship-finance-kicker">FEE BREAKDOWN</span><h4>Fee Structure & Monthly Breakup</h4><p>Every charge, its total amount and monthly share</p></div></header>
        <div className="scholarship-vertical-table-wrap">
          <table className="scholarship-vertical-table">
            <thead><tr><th>Fee component</th><th>Amount</th><th>Monthly breakup</th></tr></thead>
            <tbody>
              {items.map((item,index)=><tr key={`${item.label}-${index}`} className={item.tone==="discount"?"is-discount":""}>
                <th scope="row">{item.label}</th><td>{money(item.amount)}</td><td>{money(monthlyAmounts[index]??0)}</td>
              </tr>)}
              <tr className="scholarship-fee-total"><th scope="row">Net payable total</th><td>{money(total)}</td><td>{money(monthlyTotal)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="scholarship-finance-footnote">Monthly amounts are calculated using the selected fee duration.</p>
      </section>
      <section className="scholarship-finance-card scholarship-quarter-card" aria-label="Quarterly payment schedule">
        <header className="scholarship-finance-card-heading"><span className="scholarship-finance-icon quarter">◷</span><div><span className="scholarship-finance-kicker">PAYMENT PLANNER</span><h4>Quarterly Payment Plan</h4><p>Net payable amount divided into four instalments</p></div></header>
        <div className="scholarship-vertical-table-wrap">
          <table className="scholarship-vertical-table scholarship-quarter-table">
            <thead><tr><th>Quarter</th><th>Amount</th><th>Pay fee</th></tr></thead>
            <tbody>{quarters.map((amount,index)=><tr key={index}><th scope="row"><span className="scholarship-quarter-pill">Q{index+1}</span> Quarter {index+1}</th><td>{money(amount)}</td><td><span className="scholarship-due-date">{due[index]}</span></td></tr>)}</tbody>
            <tfoot><tr><th scope="row">Total</th><td colSpan={2}>{money(total)}</td></tr></tfoot>
          </table>
        </div>
        <p className="scholarship-finance-footnote">The final instalment adjusts any paise rounding remainder so all four payments add up exactly to the net payable total.</p>
      </section>
    </div>
    {showDocuments&&<section className="scholarship-documents-card">
      <header><span className="scholarship-documents-icon">✓</span><div><span className="scholarship-finance-kicker">PARENT CHECKLIST</span><h4>Documents Required</h4><p>Please keep the following documents ready for admission.</p></div></header>
      <ol>{DOCUMENTS.map((item,index)=><li key={index}><span>{String(index+1).padStart(2,"0")}</span><p>{item}</p></li>)}</ol>
    </section>}
  </div>;
}
