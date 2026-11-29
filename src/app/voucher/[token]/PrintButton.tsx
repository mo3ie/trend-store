"use client";
export default function PrintButton() {
  return (
    <button onClick={() => window.print()} className="v-btn v-btn-ghost" data-noprint>
      🖨️ احفظ / اطبع (PDF)
    </button>
  );
}
