import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { MonthlyTalentCreditRow } from "../../data/monthlyTalentCreditHistory";

interface CreditHistoryModalProps {
  rows: MonthlyTalentCreditRow[];
  status: "loading" | "ready" | "error";
  onClose: () => void;
  viewportWidth: number;
  onRetry: () => void;
}

export default function CreditHistoryModal({
  rows,
  status,
  onClose,
  viewportWidth,
  onRetry,
}: CreditHistoryModalProps) {
  // Shared responsive breakpoints keep both history entry points visually aligned.
  const isMobile = viewportWidth < 640;
  const isTablet = viewportWidth >= 640 && viewportWidth < 1100;

  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const cell: CSSProperties = {
    padding: isMobile ? "10px 8px" : "12px 14px",
    borderBottom: "1px solid #E8EEF5",
    fontSize: isMobile ? 11 : 13,
    whiteSpace: "nowrap",
  };

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: isMobile ? 12 : isTablet ? 18 : 22,
        background: "rgba(15, 23, 42, .56)",
        backdropFilter: "blur(5px)",
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="talent-credit-history-title"
        style={{
          width: "100%",
          boxSizing: "border-box",
          maxWidth: isMobile ? 620 : isTablet ? 760 : 920,
          maxHeight: isMobile ? "88dvh" : isTablet ? "84dvh" : "82vh",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          background: "#FFFFFF",
          borderRadius: isMobile || isTablet ? 20 : 22,
          boxShadow: "0 24px 80px rgba(15,23,42,.24)",
          border: "1px solid #E2E8F0",
        }}
      >
        <header
          style={{
            padding: isMobile ? "18px 16px 14px" : "23px 26px 18px",
            background: "linear-gradient(135deg, #F0FDF4 0%, #FFFFFF 76%)",
            borderBottom: "1px solid #E2E8F0",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ color: "#15803D", fontSize: 10, fontWeight: 900, letterSpacing: 1.1 }}>
              STUDENT CREDIT RECORD
            </div>
            <h2
              id="talent-credit-history-title"
              style={{ margin: "5px 0 4px", color: "#12345A", fontSize: isMobile ? 20 : 24, fontWeight: 900 }}
            >
              Talent Credits History
            </h2>
            <p style={{ margin: 0, color: "#64748B", fontSize: 12, lineHeight: 1.5 }}>
             Monthly daily lecture feedbacks and doubt resolution feedbacks are counted, including credits earned and lost.     
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close credit history"
            style={{
              width: 34,
              height: 34,
              flex: "0 0 auto",
              border: "1px solid #DCE5EF",
              borderRadius: 11,
              background: "#FFFFFF",
              color: "#475569",
              fontSize: 20,
              cursor: "pointer",
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </header>

        <div style={{ overflow: "auto", padding: isMobile ? 12 : 20 }}>
          <div
            style={{
              marginBottom: 13,
              padding: "11px 13px",
              borderRadius: 12,
              background: "#F8FAFC",
              color: "#475569",
              fontSize: 11,
              lineHeight: 1.5,
            }}
          >
            This history is reconstructed from the existing credit records.
          </div>

          {status === "loading" ? (
            <div role="status" style={{ padding: 28, textAlign: "center", color: "#64748B", fontSize: 13 }}>
              Loading your monthly credit history…
            </div>
          ) : status === "error" ? (
            <div role="alert" style={{ padding: 28, textAlign: "center", color: "#B91C1C", fontSize: 13 }}>
              <div>Credit history could not be loaded. Please try again.</div>
              <button
                type="button"
                onClick={onRetry}
                style={{ marginTop: 12, border: 0, borderRadius: 9, background: "#143B73", color: "#FFFFFF", padding: "9px 15px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}
              >
                Retry loading history
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "#64748B", fontSize: 13 }}>
              No monthly credit records are available yet.
            </div>
          ) : (
            <div style={{ overflowX: "auto", border: "1px solid #E2E8F0", borderRadius: 13 }}>
              <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr style={{ background: "#F1F5F9", color: "#334155" }}>
                    {["Month", "Daily feedback gain", "Missed feedback", "Doubt feedback gain", "Missed doubt feedback", "Total earned", "Total lost", "Net credits"].map((heading) => (
                      <th key={heading} style={{ ...cell, fontSize: 10, fontWeight: 900, letterSpacing: .25 }}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.monthKey}>
                      <td style={{ ...cell, color: "#12345A", fontWeight: 800 }}>{row.monthLabel}</td>
                      <td style={{ ...cell, color: "#15803D", fontWeight: 700 }}>+{row.loop1Earned}</td>
                      <td style={{ ...cell, color: row.loop1Lost > 0 ? "#DC2626" : "#64748B", fontWeight: 700 }}>{row.loop1Lost > 0 ? `-${row.loop1Lost}` : "0"}</td>
                      <td style={{ ...cell, color: "#15803D", fontWeight: 700 }}>+{row.loop2Earned}</td>
                      <td style={{ ...cell, color: row.loop2Lost > 0 ? "#DC2626" : "#64748B", fontWeight: 700 }}>{row.loop2Lost > 0 ? `-${row.loop2Lost}` : "0"}</td>
                      <td style={{ ...cell, color: "#15803D", fontWeight: 900 }}>+{row.earnedCredits}</td>
                      <td style={{ ...cell, color: row.lostCredits > 0 ? "#DC2626" : "#64748B", fontWeight: 900 }}>
                        {row.lostCredits > 0 ? `-${row.lostCredits}` : "0"}
                      </td>
                      <td style={{ ...cell, color: row.netCredits >= 0 ? "#15803D" : "#DC2626", fontWeight: 900 }}>
                        {row.netCredits > 0 ? "+" : ""}{row.netCredits}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <footer style={{ padding: isMobile ? "12px 16px 16px" : "14px 22px", borderTop: "1px solid #E2E8F0", display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 0, borderRadius: 10, background: "#143B73", color: "#FFFFFF", padding: "10px 19px", fontSize: 12, fontWeight: 800, cursor: "pointer" }}
          >
            Close history
          </button>
        </footer>
      </section>
    </div>
  );
}
