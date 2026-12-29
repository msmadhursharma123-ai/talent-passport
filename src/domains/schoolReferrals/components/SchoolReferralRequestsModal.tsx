import { createPortal } from "react-dom";
import { useEffect, useRef } from "react";
import SchoolReferralRequestsPage from "./SchoolReferralRequestsPage";
import "../styles/schoolReferrals.css";

export default function SchoolReferralRequestsModal({ onClose }: { onClose: () => void }) {
  const onCloseRef = useRef(onClose);
  const dialogRef = useRef<HTMLElement | null>(null);
  onCloseRef.current = onClose;
  useEffect(() => {
    const dialog = dialogRef.current;
    const focusable = () => dialog ? Array.from<HTMLElement>(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    )).filter(el => el.getClientRects().length > 0) : [];
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onCloseRef.current(); return; }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); dialog?.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialog?.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (dialog && !dialog.contains(event.target as Node)) focusable()[0]?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return createPortal(<div className="tp-referral-admin-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={dialogRef} tabIndex={-1} className="tp-referral-admin-modal" role="dialog" aria-modal="true" aria-labelledby="tp-referral-admin-modal-title">
      <header className="tp-referral-admin-modal-head"><div><span className="tp-referral-eyebrow">SCHOOL ADMIN PORTAL</span><h2 id="tp-referral-admin-modal-title">References Request</h2></div><button type="button" className="tp-referral-close" onClick={onClose} aria-label="Close references request">×</button></header>
      <div className="tp-referral-admin-modal-content"><SchoolReferralRequestsPage /></div>
    </section>
  </div>, document.body);
}
