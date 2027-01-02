/* ==========================================================================
   Kerangka muat (skeleton) — Modern-Editorial Cartographic (Light Matte)
   - Sudut 4px pada seluruh blok skeleton, 6px pada panel utama
   - Tanpa warna skala risiko (--r1..--r4) agar bebas bias bahaya
   - Tinggi identik dengan panel terisi untuk mencegah layout jump
   ========================================================================== */

export function SkeletonBlock({ w = "100%", h = 12, style }) {
  return <span className="sk" style={{ display: "block", width: w, height: h, ...style }} />;
}

export function SummarySkeleton() {
  const topWidths = ["54%", "48%", "64%"];
  const labelWidths = ["82%", "78%", "76%"];
  return (
    <div className="kpi-row" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="kpi-col">
          <SkeletonBlock w={topWidths[i]} h={18} />
          <SkeletonBlock w={labelWidths[i]} h={11} style={{ marginTop: 6 }} />
        </div>
      ))}
    </div>
  );
}

export function RankingSkeleton({ rows = 6 }) {
  return (
    <div className="rank-list" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="rank-item rank-item--sk">
          <span className="rank-row" style={{ minHeight: 18, alignItems: "center" }}>
            <SkeletonBlock w={`${62 - i * 5}%`} h={11} />
            <SkeletonBlock w={32} h={11} />
          </span>
          <SkeletonBlock w={`${76 - i * 9}%`} h={5} style={{ marginTop: 6 }} />
        </div>
      ))}
    </div>
  );
}

export function RankFooterSkeleton() {
  return (
    <div className="rank-footer" aria-hidden="true">
      <div className="rank-footer-sk">
        <SkeletonBlock w="40%" h={11} />
        <SkeletonBlock w={12} h={11} />
      </div>
    </div>
  );
}

export function BriefSummarySkeleton() {
  return (
    <aside
      className="summary-brief-card matte-panel"
      aria-label="Memuat ringkasan risiko provinsi"
      aria-busy="true"
    >
      <span className="eyebrow">Ringkasan</span>
      <div className="summary-brief-sk-lines" aria-hidden="true">
        <SkeletonBlock w="96%" h={11} />
        <SkeletonBlock w="90%" h={11} />
        <SkeletonBlock w="93%" h={11} />
        <SkeletonBlock w="58%" h={11} />
      </div>
      <div className="summary-brief-hint" aria-hidden="true">
        <SkeletonBlock w="76%" h={10} />
      </div>
    </aside>
  );
}

export function ExplainSkeleton() {
  return (
    <div className="explain-sk" aria-hidden="true">
      <SkeletonBlock w="42%" h={9} style={{ marginBottom: 8 }} />
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ marginBottom: i === 2 ? 0 : 7 }}>
          <span style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
            <SkeletonBlock w={`${64 - i * 10}%`} h={10} />
            <SkeletonBlock w={28} h={10} />
          </span>
          <SkeletonBlock w={`${80 - i * 18}%`} h={4} />
        </div>
      ))}
    </div>
  );
}

/* Siluet asli Provinsi Riau dengan fill abu-abu hangat & pulse halus saat memuat sel */
export function RiauSilhouetteSkeleton({ outlineD }) {
  if (!outlineD) return null;
  return (
    <g className="riau-loading-group" pointerEvents="none">
      <path d={outlineD} className="riau-loading-fill" />
    </g>
  );
}
