import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import riauContextBasemap from "./assets/riauContextBasemap.json";
import {
  albersForward,
  albersInverse,
  buildPromptChips,
  detectGridCRS,
  formatCellCode,
  formatDecID,
  formatGeoPair,
  formatIntID,
  formatLat,
  formatLon,
  formatPctID,
  formatSourceLabel,
  normalizeExplainability,
  provenance,
} from "./evidence";
import {
  BriefSummarySkeleton,
  ExplainSkeleton,
  RankFooterSkeleton,
  RankingSkeleton,
  RiauSilhouetteSkeleton,
  SkeletonBlock,
  SummarySkeleton,
} from "./Skeletons";

/* ==========================================================================
   Karhutla Riau — Antarmuka Geospatial Intelligence
   Arah Visual Akhir: Muted Editorial Cartographic (Light Matte, Tanpa Top Bar)
   - Kanvas penuh 100vw x 100dvh (#E4E3DD) mentok ke seluruh tepi layar
   - Brand KARHUTLA RIAU menyatu di puncak Left Dock + tombol chevron collapse
   - Status & (i) Metodologi berupa floating pill tipis (35px) di kanan atas
   - Viewfinder corner-bracket [ ] + callout tag "Sel #id" langsung di peta
   - Integrasi /api/explainability/{cell_idx} dengan AbortController + cache
   - Zero emoji (murni ikon vektor SVG stroke-width: 1.5)
   ========================================================================== */

const API = (import.meta.env.VITE_API_BASE ?? "http://localhost:8000").replace(/\/+$/, "");
const HORIZON_DAYS = 7;
const DRAG_THRESHOLD_PX = 4;
const WHEEL_COMMIT_DEBOUNCE_MS = 110;
const TIER_KEYS = ["low", "mid", "high", "vhigh"];
const GRID_KEY_OFFSET = 2048;
const GRID_KEY_STRIDE = 4096;

function packGridKey(col, row) {
  return (row + GRID_KEY_OFFSET) * GRID_KEY_STRIDE + (col + GRID_KEY_OFFSET);
}

/* Ambang risiko persis mengikuti app/predictor._level_from_score di backend. */
const STOPS = [
  {
    key: "low",
    label: "Rendah",
    from: 0,
    to: 0.3,
    color: "var(--r1)",
    barColor: "var(--r1-bar)",
    badgeBg: "#ECEAE3",
    badgeInk: "#4F4D46",
    badgeBorder: "#D4D1C7",
  },
  {
    key: "mid",
    label: "Sedang",
    from: 0.3,
    to: 0.5,
    color: "var(--r2)",
    barColor: "var(--r2)",
    badgeBg: "#F3ECDD",
    badgeInk: "#785922",
    badgeBorder: "#DFCFAF",
  },
  {
    key: "high",
    label: "Tinggi",
    from: 0.5,
    to: 0.72,
    color: "var(--r3)",
    barColor: "var(--r3)",
    badgeBg: "#F4E6DE",
    badgeInk: "#8C4121",
    badgeBorder: "#E2C6B6",
  },
  {
    key: "vhigh",
    label: "Sangat Tinggi",
    from: 0.72,
    to: 1,
    color: "var(--r4)",
    barColor: "var(--r4)",
    badgeBg: "#F2E2E2",
    badgeInk: "#8A2424",
    badgeBorder: "#DFC2C2",
  },
];

const byKey = Object.fromEntries(STOPS.map((s) => [s.key, s]));

function stopForScore(score) {
  if (score > 0.72) return byKey.vhigh;
  if (score > 0.5) return byKey.high;
  if (score > 0.3) return byKey.mid;
  return byKey.low;
}

async function getJSON(path, options) {
  const res = await fetch(API + path, options);
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return res.json();
}

function dedupe(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (seen.has(row.cell_idx)) continue;
    seen.add(row.cell_idx);
    out.push(row);
  }
  return out;
}

/* -------------------------------------------------------------------------
   Ikon Vektor SVG Inline (stroke-width: 1.5, zero emoji)
   ------------------------------------------------------------------------- */

function IconInfo({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.2v4M8 4.8h.01" />
    </svg>
  );
}

function IconChevron({ dir = "down", size = 14 }) {
  const paths = {
    left: "M10 3.5L5.5 8 10 12.5",
    right: "M6 3.5L10.5 8 6 12.5",
    down: "M4 6.2L8 10.2 12 6.2",
    up: "M4 9.8L8 5.8 12 9.8",
  };
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[dir]} />
    </svg>
  );
}

function IconClose({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" />
    </svg>
  );
}

function IconPlus({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3.5v9M3.5 8h9" />
    </svg>
  );
}

function IconMinus({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M3.5 8h9" />
    </svg>
  );
}

function IconReset({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10" />
      <circle cx="8" cy="8" r="1.4" />
    </svg>
  );
}

function IconRefresh({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.68" />
      <path d="M13.5 2.5v2.6h-2.6" />
    </svg>
  );
}

function IconTargetHint({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="4.2" />
      <path d="M8 1.8v2.2M8 12v2.2M1.8 8H4M12 8h2.2" />
    </svg>
  );
}

/* -------------------------------------------------------------------------
   Proyeksi Dasar Peta Riau dari /api/grid/meta
   Dilengkapi proyeksi statis awal dari riauContextBasemap.json (Albers ID)
   agar basemap vektor, graticule, dan siluet Riau tampil instan sejak mount.
   ------------------------------------------------------------------------- */

const INITIAL_ALBERS_FRAME = {
  minx: -1445000,
  miny: -355000,
  cols: 85,
  rows: 82,
  cell: 5000,
};

function buildProjectionFromFrame(frame, outlineRings, crsOverride) {
  const mapW = frame.cols * frame.cell;
  const mapH = frame.rows * frame.cell;
  const vbW = 640;
  const vbH = (mapH / mapW) * vbW;
  const scale = vbW / mapW;

  const toBase = (x, y) => [(x - frame.minx) * scale, vbH - (y - frame.miny) * scale];
  const toWorld = (bx, by) => [frame.minx + bx / scale, frame.miny + (vbH - by) / scale];

  let d = "";
  let minBX = Infinity;
  let maxBX = -Infinity;
  let minBY = Infinity;
  let maxBY = -Infinity;

  for (const ring of outlineRings) {
    ring.forEach(([x, y], i) => {
      const [sx, sy] = toBase(x, y);
      if (sx < minBX) minBX = sx;
      if (sx > maxBX) maxBX = sx;
      if (sy < minBY) minBY = sy;
      if (sy > maxBY) maxBY = sy;
      d += (i === 0 ? "M" : "L") + sx.toFixed(2) + "," + sy.toFixed(2) + " ";
    });
    d += "Z ";
  }

  const outlineBounds =
    Number.isFinite(minBX) && maxBX > minBX && maxBY > minBY
      ? { minBX, maxBX, minBY, maxBY }
      : { minBX: 0, maxBX: vbW, minBY: 0, maxBY: vbH };

  const crs = crsOverride ?? detectGridCRS(frame);
  const lonLatToBase = crs.lonLatToGrid
    ? (lon, lat) => {
        const [gx, gy] = crs.lonLatToGrid(lon, lat);
        return toBase(gx, gy);
      }
    : null;
  const baseToLonLat = crs.gridToLonLat
    ? (bx, by) => {
        const [gx, gy] = toWorld(bx, by);
        return crs.gridToLonLat(gx, gy);
      }
    : null;

  /* Hitung kotak batas aman dalam (inscribed safe rectangle) dari riauContextBasemap.safeClip
     agar keempat tepi viewBox tidak pernah menembus garis potong luar basemap. */
  let maxViewBounds = {
    minBX: -vbW * 0.7,
    maxBX: vbW * 1.7,
    minBY: -vbH * 0.65,
    maxBY: vbH * 1.65,
  };
  if (lonLatToBase && riauContextBasemap.safeClip) {
    const { minLon, maxLon, minLat, maxLat } = riauContextBasemap.safeClip;
    const midLon = (minLon + maxLon) / 2;
    const midLat = (minLat + maxLat) / 2;
    const westPts = [maxLat, midLat, minLat].map((lat) => lonLatToBase(minLon, lat)[0]);
    const eastPts = [maxLat, midLat, minLat].map((lat) => lonLatToBase(maxLon, lat)[0]);
    const northPts = [minLon, midLon, maxLon].map((lon) => lonLatToBase(lon, maxLat)[1]);
    const southPts = [minLon, midLon, maxLon].map((lon) => lonLatToBase(lon, minLat)[1]);
    const safeMinBX = Math.max(...westPts);
    const safeMaxBX = Math.min(...eastPts);
    const safeMinBY = Math.max(...northPts);
    const safeMaxBY = Math.min(...southPts);
    if (safeMaxBX > safeMinBX + 200 && safeMaxBY > safeMinBY + 200) {
      maxViewBounds = {
        minBX: safeMinBX,
        maxBX: safeMaxBX,
        minBY: safeMinBY,
        maxBY: safeMaxBY,
      };
    }
  }

  return {
    vbW,
    vbH,
    mapW,
    mapH,
    scale,
    cellPx: frame.cell * scale,
    outlineD: d,
    outlineBounds,
    maxViewBounds,
    toBase,
    toWorld,
    lonLatToBase,
    baseToLonLat,
    crs,
    meta: frame,
  };
}

const STATIC_INITIAL_PROJECTION = (() => {
  const projectedRings = (riauContextBasemap.inlandUnderlay || []).map((ring) =>
    ring.map(([lon, lat]) => albersForward(lon, lat))
  );
  const staticCrs = {
    type: "albers_id",
    hasGeoTransform: true,
    metersPerUnitX: 1,
    metersPerUnitY: 1,
    lonLatToGrid: albersForward,
    gridToLonLat: albersInverse,
  };
  return buildProjectionFromFrame(INITIAL_ALBERS_FRAME, projectedRings, staticCrs);
})();

function toRings(outline) {
  const rings = [];
  const walk = (node) => {
    if (!Array.isArray(node) || node.length === 0) return;
    if (Array.isArray(node[0]) && typeof node[0][0] === "number") {
      rings.push(node);
      return;
    }
    node.forEach(walk);
  };
  walk(outline);
  return rings;
}

function useProjection(meta) {
  return useMemo(() => {
    if (!meta) return STATIC_INITIAL_PROJECTION;
    return buildProjectionFromFrame(meta, toRings(meta.outline));
  }, [meta]);
}

/* Kamera default memosisikan siluet Riau secara proporsional & penuh di koridor bebas
   antara Left Dock (kiri), kartu kanan-atas (Ringkasan / Inspektor), dan AI Command Bar. */
function computeDefaultCamera(proj, stageW, stageH, dockCollapsed) {
  const isMobile = stageW <= 900;
  const leftPad = isMobile ? 18 : dockCollapsed ? 80 : 342;
  const rightPad = isMobile ? 18 : 328;
  const topPad = isMobile ? 22 : 34;
  const bottomPad = isMobile ? 24 : 114;

  const { minBX, maxBX, minBY, maxBY } = proj.outlineBounds;
  const polyW = Math.max(1, maxBX - minBX);
  const polyH = Math.max(1, maxBY - minBY);

  const safeW = Math.max(180, stageW - leftPad - rightPad);
  const safeH = Math.max(180, stageH - topPad - bottomPad);

  /* Skala ~1.45x-1.52x mengisi koridor bebas tanpa menyentuh panel UI */
  const fitScale = Math.min(safeW / polyW, safeH / polyH);
  const k = (isMobile ? 0.92 : 0.96) * fitScale;

  const polyCenterX = (minBX + maxBX) / 2;
  const polyCenterY = (minBY + maxBY) / 2;

  const safeCenterX = leftPad + safeW / 2;
  const safeCenterY = topPad + safeH / 2;

  return {
    k,
    fitK: k,
    tx: safeCenterX - polyCenterX * k,
    ty: safeCenterY - polyCenterY * k,
  };
}

/* Clamping ketat pada kamera SVG (minZoom + maxBounds viewBox + jangkar koridor Riau):
   1. minK menjamin lebar & tinggi viewBox selalu <= kotak aman basemap di rasio layar apa pun.
   2. Pusat koridor pandang bebas tetap berada dalam rentang poligon Riau agar peta Riau
      tidak pernah terseret keluar area utama atau tenggelam di balik panel.
   3. Hard-clamp akhir pada keempat tepi viewBox terhadap proj.maxViewBounds sehingga
      garis potong (clipping edge) luar basemap tidak pernah muncul di layar. */
function clampCamera(rawCam, proj, stageW, stageH, dockCollapsed, defaultCam) {
  if (!rawCam || !proj || !defaultCam) return defaultCam;

  const bounds = proj.maxViewBounds;
  const boundsW = Math.max(1, bounds.maxBX - bounds.minBX);
  const boundsH = Math.max(1, bounds.maxBY - bounds.minBY);

  const minKForBounds = Math.max(stageW / boundsW, stageH / boundsH);
  const minK = Math.max(defaultCam.fitK * 0.75, minKForBounds);
  const maxK = Math.max(minK, defaultCam.fitK * 9);
  const k = Math.max(minK, Math.min(maxK, rawCam.k));

  let tx = rawCam.tx;
  let ty = rawCam.ty;

  /* 1. Jangkar koridor pandang utama agar Riau selalu berada di koridor bebas */
  const isMobile = stageW <= 900;
  const leftPad = isMobile ? 18 : dockCollapsed ? 80 : 342;
  const rightPad = isMobile ? 18 : 328;
  const topPad = isMobile ? 22 : 34;
  const bottomPad = isMobile ? 24 : 114;
  const corridorCX = leftPad + Math.max(120, stageW - leftPad - rightPad) / 2;
  const corridorCY = topPad + Math.max(120, stageH - topPad - bottomPad) / 2;

  const { minBX: rMinX, maxBX: rMaxX, minBY: rMinY, maxBY: rMaxY } = proj.outlineBounds;
  const corridorMinTx = corridorCX - rMaxX * k;
  const corridorMaxTx = corridorCX - rMinX * k;
  const corridorMinTy = corridorCY - rMaxY * k;
  const corridorMaxTy = corridorCY - rMinY * k;

  if (corridorMinTx <= corridorMaxTx) {
    tx = Math.max(corridorMinTx, Math.min(corridorMaxTx, tx));
  }
  if (corridorMinTy <= corridorMaxTy) {
    ty = Math.max(corridorMinTy, Math.min(corridorMaxTy, ty));
  }

  /* 2. Hard-clamp keempat tepi viewBox agar tidak pernah melewati batas aman basemap */
  const hardMinTx = stageW - bounds.maxBX * k;
  const hardMaxTx = -bounds.minBX * k;
  const hardMinTy = stageH - bounds.maxBY * k;
  const hardMaxTy = -bounds.minBY * k;

  if (hardMinTx <= hardMaxTx) {
    tx = Math.max(hardMinTx, Math.min(hardMaxTx, tx));
  } else {
    tx = (hardMinTx + hardMaxTx) / 2;
  }

  if (hardMinTy <= hardMaxTy) {
    ty = Math.max(hardMinTy, Math.min(hardMaxTy, ty));
  } else {
    ty = (hardMinTy + hardMaxTy) / 2;
  }

  return {
    fitK: defaultCam.fitK,
    k,
    tx,
    ty,
  };
}

function computeAnchoredZoomCamera(
  curCam,
  factor,
  anchorX,
  anchorY,
  proj,
  stageW,
  stageH,
  dockCollapsed,
  defaultCam
) {
  const rawK = curCam.k * factor;
  const preCandidate = {
    fitK: defaultCam.fitK,
    k: rawK,
    tx: anchorX - ((anchorX - curCam.tx) / curCam.k) * rawK,
    ty: anchorY - ((anchorY - curCam.ty) / curCam.k) * rawK,
  };
  const clampedK = clampCamera(
    preCandidate,
    proj,
    stageW,
    stageH,
    dockCollapsed,
    defaultCam
  ).k;
  return clampCamera(
    {
      fitK: defaultCam.fitK,
      k: clampedK,
      tx: anchorX - ((anchorX - curCam.tx) / curCam.k) * clampedK,
      ty: anchorY - ((anchorY - curCam.ty) / curCam.k) * clampedK,
    },
    proj,
    stageW,
    stageH,
    dockCollapsed,
    defaultCam
  );
}

/* -------------------------------------------------------------------------
   Indeks Spasial O(1) & Penggabungan Run-Length 3.598 Sel -> Maksimal 4 <path>
   ------------------------------------------------------------------------- */

function buildCellSpatialIndex(proj, cells) {
  if (!proj || !cells || cells.length === 0) return null;
  const s = proj.cellPx;
  const [bx0, by0] = proj.toBase(cells[0].x, cells[0].y);
  const lookup = new Map();
  const rowsByTier = {
    low: new Map(),
    mid: new Map(),
    high: new Map(),
    vhigh: new Map(),
  };

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const [bx, by] = proj.toBase(cell.x, cell.y);
    const col = Math.round((bx - bx0) / s);
    const row = Math.round((by - by0) / s);
    const tier = Object.hasOwn(byKey, cell.risk_level) ? cell.risk_level : "low";
    lookup.set(packGridKey(col, row), { cell, bx, by });

    let rowEntries = rowsByTier[tier].get(row);
    if (!rowEntries) {
      rowEntries = [];
      rowsByTier[tier].set(row, rowEntries);
    }
    rowEntries.push({ col, bx, by });
  }

  /* Gabungkan sel-sel bersebelahan horizontal dalam kelas risiko yang sama
     menjadi satu sub-persegi panjang agar jumlah verteks turun ~88% */
  const pathsByTier = { low: "", mid: "", high: "", vhigh: "" };
  const pad = 0.14;
  for (const tier of TIER_KEYS) {
    let d = "";
    for (const [row, entries] of rowsByTier[tier].entries()) {
      entries.sort((a, b) => a.col - b.col);
      let idx = 0;
      while (idx < entries.length) {
        const start = entries[idx];
        const onStartLattice =
          Math.abs(start.bx - (bx0 + start.col * s)) < 0.02 &&
          Math.abs(start.by - (by0 + row * s)) < 0.02;
        let endIdx = idx;
        if (onStartLattice) {
          while (
            endIdx + 1 < entries.length &&
            entries[endIdx + 1].col === entries[endIdx].col + 1 &&
            Math.abs(entries[endIdx + 1].bx - (bx0 + entries[endIdx + 1].col * s)) < 0.02 &&
            Math.abs(entries[endIdx + 1].by - (by0 + row * s)) < 0.02
          ) {
            endIdx++;
          }
        }
        const runLen = endIdx - idx + 1;
        const x = start.bx - s / 2 - pad;
        const y = start.by - s / 2 - pad;
        const w = runLen * s + pad * 2;
        const h = s + pad * 2;
        d += `M${x.toFixed(2)},${y.toFixed(2)}h${w.toFixed(2)}v${h.toFixed(2)}h-${w.toFixed(2)}Z`;
        idx = endIdx + 1;
      }
    }
    pathsByTier[tier] = d;
  }

  return {
    bx0,
    by0,
    cellPx: s,
    lookup,
    pathsByTier,
  };
}

/* -------------------------------------------------------------------------
   Layer Konteks Geografis (Basemap Vektor Statis Natural Earth 10m)
   Diproyeksikan dengan matematika CRS yang sama persis dengan /api/grid/meta.
   ------------------------------------------------------------------------- */

const ContextBasemapLayer = memo(function ContextBasemapLayer({ proj }) {
  const paths = useMemo(() => {
    if (!proj?.lonLatToBase) return null;

    const ringsToPath = (rings) => {
      let d = "";
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const [bx, by] = proj.lonLatToBase(ring[i][0], ring[i][1]);
          d += (i === 0 ? "M" : "L") + bx.toFixed(2) + "," + by.toFixed(2) + " ";
        }
        d += "Z ";
      }
      return d;
    };

    const underlayD = ringsToPath(riauContextBasemap.inlandUnderlay || []);
    let neighborsD = "";
    for (const reg of riauContextBasemap.regions || []) {
      neighborsD += ringsToPath(reg.rings);
    }

    return { underlayD, neighborsD };
  }, [proj]);

  if (!paths) return null;

  return (
    <g className="basemap-context-group" pointerEvents="none">
      {paths.underlayD && <path d={paths.underlayD} className="basemap-underlay" />}
      {paths.neighborsD && <path d={paths.neighborsD} className="basemap-neighbor" />}
    </g>
  );
});

const CartographicLabelsLayer = memo(function CartographicLabelsLayer({ proj, pxToBase }) {
  const items = useMemo(() => {
    if (!proj?.lonLatToBase) return null;
    const regionLabels = [
      { lines: ["SUMATERA", "UTARA"], lon: 99.96, lat: 1.8, kind: "province" },
      { lines: ["SUMATERA", "BARAT"], lon: 100.3, lat: -0.54, kind: "province" },
      { lines: ["JAMBI"], lon: 103.08, lat: -1.03, kind: "province" },
      { lines: ["SELAT MALAKA"], lon: 102.02, lat: 1.96, angle: 35, kind: "water" },
    ].map((lbl) => ({
      ...lbl,
      pos: proj.lonLatToBase(lbl.lon, lbl.lat),
    }));

    const cities = (riauContextBasemap.cities || []).map((c) => ({
      ...c,
      pos: proj.lonLatToBase(c.lon, c.lat),
    }));

    return { regionLabels, cities };
  }, [proj]);

  if (!items) return null;

  const regFont = 10.5 * pxToBase;
  const lineGap = 13.5 * pxToBase;
  const cityFont = 11 * pxToBase;
  const dotR = 2.1 * pxToBase;
  const capRingR = 4.1 * pxToBase;

  return (
    <g className="cartographic-labels" pointerEvents="none">
      {items.regionLabels.map((lbl) => {
        const [bx, by] = lbl.pos;
        if (lbl.kind === "water") {
          return (
            <text
              key={lbl.lines.join("-")}
              x={bx}
              y={by}
              textAnchor="middle"
              transform={`rotate(${lbl.angle || 0} ${bx} ${by})`}
              className="atlas-water-label"
              style={{ fontSize: `${regFont}px` }}
            >
              {lbl.lines[0]}
            </text>
          );
        }
        return (
          <text
            key={lbl.lines.join("-")}
            x={bx}
            y={by}
            textAnchor="middle"
            className="atlas-region-label"
            style={{ fontSize: `${regFont}px` }}
          >
            {lbl.lines.map((line, i) => (
              <tspan key={line} x={bx} dy={i === 0 ? 0 : lineGap}>
                {line}
              </tspan>
            ))}
          </text>
        );
      })}

      {items.cities.map((c) => {
        const [bx, by] = c.pos;
        return (
          <g key={c.name}>
            {c.capital && (
              <circle
                cx={bx}
                cy={by}
                r={capRingR}
                fill="rgba(248, 247, 244, 0.55)"
                stroke="#3a3935"
                strokeWidth={0.9}
                vectorEffect="non-scaling-stroke"
              />
            )}
            <circle
              cx={bx}
              cy={by}
              r={dotR}
              fill="#242422"
              stroke="#f8f7f4"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={bx}
              y={by + cityFont * 1.28}
              textAnchor="middle"
              className="atlas-city-label"
              style={{ fontSize: `${cityFont}px` }}
            >
              {c.name}
            </text>
          </g>
        );
      })}
    </g>
  );
});

/* -------------------------------------------------------------------------
   Lapisan Sel Peta Riau Terkompresi (Maks 4 <path> + 1 <rect> Hover Overlay)
   Di-memo ketat agar perubahan state UI lain tidak pernah me-render ulang peta.
   ------------------------------------------------------------------------- */

const RiauCellsLayer = memo(function RiauCellsLayer({
  proj,
  spatial,
  activeTier,
  outlinePathRef,
  hoverRectRef,
}) {
  if (!spatial) return null;
  const { bx0, by0, cellPx, pathsByTier } = spatial;
  const { minBX, maxBX, minBY, maxBY } = proj.outlineBounds;

  return (
    <>
      <defs>
        <clipPath id="riau-clip">
          <path d={proj.outlineD} clipRule="evenodd" />
        </clipPath>
        <pattern
          id="riau-cell-grid"
          x={(bx0 - cellPx / 2).toFixed(3)}
          y={(by0 - cellPx / 2).toFixed(3)}
          width={cellPx.toFixed(4)}
          height={cellPx.toFixed(4)}
          patternUnits="userSpaceOnUse"
        >
          <path
            d={`M ${cellPx.toFixed(3)} 0 L 0 0 0 ${cellPx.toFixed(3)}`}
            fill="none"
            stroke="rgba(36, 36, 34, 0.048)"
            strokeWidth={0.32}
          />
        </pattern>
      </defs>

      {/* Halo tepi halus + warna dasar daratan linen pucat (#E9E7DF) */}
      <path
        ref={outlinePathRef}
        d={proj.outlineD}
        fill="var(--r1)"
        stroke="rgba(36, 36, 34, 0.065)"
        strokeWidth={4}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        fillRule="evenodd"
        pointerEvents="none"
      />

      <g clipPath="url(#riau-clip)" pointerEvents="none">
        {STOPS.map((stop) => {
          const d = pathsByTier[stop.key];
          if (!d) return null;
          const isDimmed = activeTier !== null && activeTier !== stop.key;
          return (
            <path
              key={stop.key}
              d={d}
              fill={stop.color}
              className={isDimmed ? "map-tier-path map-tier-path--dim" : "map-tier-path"}
            />
          );
        })}

        {/* Garis kisi sel 5x5 km ringan berbasis pattern tunggal */}
        <rect
          x={minBX - cellPx}
          y={minBY - cellPx}
          width={maxBX - minBX + cellPx * 2}
          height={maxBY - minBY + cellPx * 2}
          fill="url(#riau-cell-grid)"
        />

        {/* Overlay tunggal highlight hover sel (diperbarui via DOM ref tanpa setState) */}
        <rect
          ref={hoverRectRef}
          className="map-hover-rect"
          style={{ display: "none" }}
        />
      </g>

      {/* Outline batas Provinsi Riau tegas bergaya publikasi kartografi (#242422) */}
      <path
        d={proj.outlineD}
        fill="none"
        stroke="var(--text-primary)"
        strokeWidth={1.35}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
        fillRule="evenodd"
      />
    </>
  );
});

/* -------------------------------------------------------------------------
   Penanda Viewfinder Corner-Bracket [ ] + Callout Matte "Sel #id" di Peta
   ------------------------------------------------------------------------- */

const SelectedCellReticle = memo(function SelectedCellReticle({
  cx,
  cy,
  cellPx,
  cellId,
  pxToBase,
}) {
  const half = Math.max(cellPx * 1.2, 11 * pxToBase);
  const arm = half * 0.56;

  const x0 = cx - half;
  const x1 = cx + half;
  const y0 = cy - half;
  const y1 = cy + half;

  const bracketsD = [
    `M ${x0} ${y0 + arm} L ${x0} ${y0} L ${x0 + arm} ${y0}`,
    `M ${x1 - arm} ${y0} L ${x1} ${y0} L ${x1} ${y0 + arm}`,
    `M ${x0} ${y1 - arm} L ${x0} ${y1} L ${x0 + arm} ${y1}`,
    `M ${x1 - arm} ${y1} L ${x1} ${y1} L ${x1} ${y1 - arm}`,
  ].join(" ");

  const labelText = formatCellCode(cellId, true);
  const fontSize = 11 * pxToBase;
  const pillH = 22 * pxToBase;
  const pillW = (labelText.length * 6.7 + 16) * pxToBase;
  const pillX = cx - pillW / 2;
  const pillY = y0 - pillH - 7 * pxToBase;
  const r = 4 * pxToBase;
  const tipW = 4.5 * pxToBase;
  const tipH = 4.5 * pxToBase;

  return (
    <g pointerEvents="none">
      <path
        d={bracketsD}
        fill="none"
        stroke="#f8f7f4"
        strokeWidth={3.6}
        strokeLinecap="square"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={bracketsD}
        fill="none"
        stroke="#242422"
        strokeWidth={1.85}
        strokeLinecap="square"
        vectorEffect="non-scaling-stroke"
      />

      <rect
        x={pillX}
        y={pillY}
        width={pillW}
        height={pillH}
        rx={r}
        ry={r}
        fill="#f8f7f4"
        stroke="#a8a59b"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={`M ${cx - tipW} ${pillY + pillH} L ${cx} ${pillY + pillH + tipH} L ${cx + tipW} ${pillY + pillH} Z`}
        fill="#f8f7f4"
        stroke="#a8a59b"
        strokeWidth={0.8}
        vectorEffect="non-scaling-stroke"
      />
      <text
        x={cx}
        y={pillY + pillH * 0.66}
        textAnchor="middle"
        fill="#242422"
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: `${fontSize}px`,
          fontWeight: 500,
        }}
      >
        {labelText}
      </text>
    </g>
  );
});

/* -------------------------------------------------------------------------
   Garis Graticule Latar Interval Lebar (1 Derajat Geografis)
   Di-memo dengan prop primitif agar tidak re-render saat UI lain berubah.
   ------------------------------------------------------------------------- */

const GraticuleLayer = memo(function GraticuleLayer({
  proj,
  vx,
  vy,
  vw,
  vh,
  padBase,
  zoomRatio,
  stageW,
  stageH,
  hasRightCard,
}) {
  const pxToBase = vw / Math.max(1, stageW);
  const fontBaseSize = 10 * pxToBase;
  const gx0 = vx - padBase;
  const gy0 = vy - padBase;
  const gw = vw + padBase * 2;
  const gh = vh + padBase * 2;

  if (proj.crs.hasGeoTransform && proj.baseToLonLat && proj.lonLatToBase) {
    const corners = [
      proj.baseToLonLat(gx0, gy0),
      proj.baseToLonLat(gx0 + gw, gy0),
      proj.baseToLonLat(gx0, gy0 + gh),
      proj.baseToLonLat(gx0 + gw, gy0 + gh),
    ];
    const lons = corners.map((c) => c[0]);
    const lats = corners.map((c) => c[1]);
    const loLon = Math.min(...lons) - 0.5;
    const hiLon = Math.max(...lons) + 0.5;
    const loLat = Math.min(...lats) - 0.5;
    const hiLat = Math.max(...lats) + 0.5;

    const step = zoomRatio > 2.8 ? 0.5 : 1.0;
    const decimals = step < 1 ? 1 : 0;

    const meridians = [];
    for (let lon = Math.floor(loLon / step) * step; lon <= hiLon && meridians.length < 24; lon += step) {
      let d = "";
      for (let i = 0; i <= 6; i++) {
        const lat = loLat + ((hiLat - loLat) * i) / 6;
        const [bx, by] = proj.lonLatToBase(lon, lat);
        d += (i === 0 ? "M" : "L") + bx.toFixed(2) + "," + by.toFixed(2) + " ";
      }
      const [topBX] = proj.lonLatToBase(lon, hiLat - 0.3);
      const [botBX] = proj.lonLatToBase(lon, loLat + 0.3);
      meridians.push({ lon, d, topBX, botBX });
    }

    const parallels = [];
    for (let lat = Math.floor(loLat / step) * step; lat <= hiLat && parallels.length < 24; lat += step) {
      let d = "";
      for (let i = 0; i <= 8; i++) {
        const lon = loLon + ((hiLon - loLon) * i) / 8;
        const [bx, by] = proj.lonLatToBase(lon, lat);
        d += (i === 0 ? "M" : "L") + bx.toFixed(2) + "," + by.toFixed(2) + " ";
      }
      const [, rightBY] = proj.lonLatToBase(hiLon - 0.3, lat);
      parallels.push({ lat, d, rightBY });
    }

    const topLabelY = vy + 15 * pxToBase;
    const bottomLabelY = vy + (stageH - 8) * pxToBase;
    const rightLabelX = vx + (stageW - 10) * pxToBase;
    const topRightClearY = hasRightCard ? 260 : 68;

    return (
      <g className="graticule-group" pointerEvents="none">
        {meridians.map(({ lon, d, topBX, botBX }) => {
          const topScreenX = (topBX - vx) / pxToBase;
          const botScreenX = (botBX - vx) / pxToBase;
          const clearTop =
            stageW <= 900
              ? topScreenX > 8 && topScreenX < stageW - 42
              : topScreenX > 338 && topScreenX < stageW - 324;
          const clearBottom = stageW > 900 && botScreenX > 338 && botScreenX < stageW - 165;
          return (
            <g key={`gm-${lon.toFixed(2)}`}>
              <path d={d} fill="none" className="graticule-line" />
              {clearTop && (
                <text
                  x={topBX + fontBaseSize * 0.35}
                  y={topLabelY}
                  className="graticule-label"
                  style={{ fontSize: `${fontBaseSize}px` }}
                >
                  {formatLon(lon, decimals)}
                </text>
              )}
              {clearBottom && (
                <text
                  x={botBX + fontBaseSize * 0.35}
                  y={bottomLabelY}
                  className="graticule-label"
                  style={{ fontSize: `${fontBaseSize}px` }}
                >
                  {formatLon(lon, decimals)}
                </text>
              )}
            </g>
          );
        })}

        {parallels.map(({ lat, d, rightBY }) => {
          const isEquator = Math.abs(lat) < 1e-6;
          const screenY = (rightBY - vy) / pxToBase;
          const clearRight =
            stageW <= 900
              ? screenY > 24 && screenY < stageH - 24
              : screenY > topRightClearY && screenY < stageH - 125;
          return (
            <g key={`gp-${lat.toFixed(2)}`}>
              <path
                d={d}
                fill="none"
                className={isEquator ? "graticule-line graticule-line--eq" : "graticule-line"}
              />
              {clearRight && (
                <text
                  x={rightLabelX}
                  y={rightBY - fontBaseSize * 0.4}
                  textAnchor="end"
                  className="graticule-label"
                  style={{ fontSize: `${fontBaseSize}px` }}
                >
                  {isEquator ? "0°" : formatLat(lat, decimals)}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  }

  /* Fallback untuk grid metrik/umum tanpa transformasi derajat: interval lebar 100 km */
  const [minWX, maxWY] = proj.toWorld(gx0, gy0);
  const [maxWX, minWY] = proj.toWorld(gx0 + gw, gy0 + gh);
  const loX = Math.min(minWX, maxWX);
  const hiX = Math.max(minWX, maxWX);
  const loY = Math.min(minWY, maxWY);
  const hiY = Math.max(minWY, maxWY);
  const step = proj.crs.type === "metric" ? 100000 : proj.meta.cell * 20;
  if (!Number.isFinite(step) || step <= 0) return null;

  const xLines = [];
  for (let x = Math.floor(loX / step) * step; x <= hiX && xLines.length < 24; x += step) {
    xLines.push(proj.toBase(x, 0)[0]);
  }
  const yLines = [];
  for (let y = Math.floor(loY / step) * step; y <= hiY && yLines.length < 24; y += step) {
    yLines.push(proj.toBase(0, y)[1]);
  }

  return (
    <g className="graticule-group" pointerEvents="none">
      {xLines.map((bx, idx) => (
        <line key={`fx-${idx}`} x1={bx} y1={gy0} x2={bx} y2={gy0 + gh} className="graticule-line" />
      ))}
      {yLines.map((by, idx) => (
        <line key={`fy-${idx}`} x1={gx0} y1={by} x2={gx0 + gw} y2={by} className="graticule-line" />
      ))}
    </g>
  );
});

/* -------------------------------------------------------------------------
   Floating Status & Metodologi Pill (Kanan-Atas, ~35px) + Modal Metodologi
   ------------------------------------------------------------------------- */

function StatusMethodologyPill({ health, error, cellCount, onOpenMethodology, methodologyOpen }) {
  const status = provenance(health, error);

  return (
    <div className="status-top-pill">
      <span className="status-top-meta" title={`Status sumber data: ${status.label}`}>
        <span className={`status-dot status-dot--${status.tone}`} />
        <span>{status.label}</span>
        {cellCount !== null && (
          <span className="num">· {formatIntID(cellCount)} sel</span>
        )}
      </span>
      <span className="status-pill-sep" aria-hidden="true" />
      <button
        type="button"
        className="methodology-trigger"
        onClick={onOpenMethodology}
        aria-expanded={methodologyOpen}
        aria-haspopup="dialog"
      >
        <IconInfo size={13.5} />
        <span>Metodologi</span>
      </button>
    </div>
  );
}

function MethodologyModal({ onClose }) {
  const cardRef = useRef(null);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    const prevFocus = document.activeElement;
    closeBtnRef.current?.focus();

    const trap = (e) => {
      if (e.key !== "Tab" || !cardRef.current) return;
      const focusables = cardRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", trap);
    return () => {
      window.removeEventListener("keydown", trap);
      if (prevFocus && typeof prevFocus.focus === "function") {
        prevFocus.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="methodology-title"
      onClick={onClose}
    >
      <div className="modal-card" ref={cardRef} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="methodology-title" className="modal-title">
            Metodologi & Sumber Data
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Tutup dialog metodologi"
          >
            <IconClose size={14} />
          </button>
        </div>
        <div className="modal-body">
          <p>
            Peta ini membagi daratan Riau ke dalam petak <strong>5 × 5 km</strong>. Angka pada tiap
            sel menunjukkan peluang munculnya minimal <strong>dua titik panas VIIRS</strong> dalam{" "}
            <strong>{HORIZON_DAYS} hari ke depan</strong>—sebagai satu prakiraan mingguan, bukan
            angka harian.
          </p>

          <div className="meta-grid">
            <div className="meta-item">
              <div className="meta-item-label">Input Cuaca & Api (14 Hari)</div>
              <div className="meta-item-val">Titik panas VIIRS, ERA5-Land, CHIRPS</div>
            </div>
            <div className="meta-item">
              <div className="meta-item-label">Kondisi Lahan</div>
              <div className="meta-item-val">Radar Sentinel-1, tutupan lahan, peta gambut</div>
            </div>
            <div className="meta-item">
              <div className="meta-item-label">Batas Kelas Risiko</div>
              <div className="meta-item-val num">0,30 · 0,50 · 0,72</div>
            </div>
            <div className="meta-item">
              <div className="meta-item-label">Unit Pemetaan</div>
              <div className="meta-item-val">Provinsi Riau · Petak 5 × 5 km</div>
            </div>
          </div>

          <div className="modal-note">
            Purwarupa riset prediksi risiko kebakaran lahan—bukan rujukan peringatan dini resmi
            pemerintah.
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
   Kartu Ringkasan Default & Inspektor Sel Kontekstual (Kanan-Atas)
   ------------------------------------------------------------------------- */

function computeHighRiskShareText(summary) {
  if (
    !summary ||
    typeof summary.high_risk_cells !== "number" ||
    !Number.isFinite(summary.high_risk_cells) ||
    typeof summary.total_cells !== "number" ||
    !Number.isFinite(summary.total_cells) ||
    summary.total_cells <= 0
  ) {
    return "—";
  }
  return formatPctID((summary.high_risk_cells / summary.total_cells) * 100, 1);
}

function DefaultSummaryCard({ summary }) {
  if (!summary) {
    return <BriefSummarySkeleton />;
  }

  const top = summary.ranking?.[0];
  const pct = computeHighRiskShareText(summary);

  return (
    <aside className="summary-brief-card matte-panel" aria-label="Ringkasan risiko provinsi">
      <span className="eyebrow">Ringkasan</span>
      <p className="summary-brief-text">
        <strong>{formatIntID(summary.high_risk_cells)}</strong> dari{" "}
        {formatIntID(summary.total_cells)} sel (<strong>{pct}</strong>) masuk risiko tinggi hingga
        sangat tinggi, termasuk{" "}
        <strong>{formatIntID(summary.predicted_hotspots)} titik kritis</strong>.
        {top && (
          <>
            {" "}
            Rata-rata tertinggi ada di <strong>{top.name}</strong> ({formatDecID(top.avg_score, 2)}).
          </>
        )}
      </p>
      <div className="summary-brief-hint">
        <IconTargetHint size={12} />
        <span>Pilih sel di peta untuk melihat detail.</span>
      </div>
    </aside>
  );
}

function CellInspector({ cell, proj, regionStats, explainState, onClose, onAskCell }) {
  if (!cell) return null;

  const stop = Object.hasOwn(byKey, cell.risk_level) ? byKey[cell.risk_level] : byKey.low;
  const stats = regionStats.get(cell.region);
  const rankIdx = stats ? stats.sortedIds.indexOf(cell.cell_idx) + 1 : 0;
  const cellLonLat = useMemo(() => {
    if (!proj?.crs.hasGeoTransform || !proj.crs.gridToLonLat) return null;
    return proj.crs.gridToLonLat(cell.x, cell.y);
  }, [proj, cell.x, cell.y]);

  return (
    <aside className="inspector-card matte-panel" aria-label="Detail sel terpilih">
      <div className="inspector-head">
        <div className="inspector-eyebrow" title={`${cell.region} · ${formatCellCode(cell.cell_idx, true)}`}>
          <span className="inspector-eyebrow-region">{cell.region}</span>
          <span style={{ color: "var(--text-secondary)", fontWeight: 500 }}>
            {" "}
            · <span className="num">{formatCellCode(cell.cell_idx, true)}</span>
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup detail sel">
          <IconClose size={14} />
        </button>
      </div>

      <div className="inspector-hero">
        <span className="inspector-prob num">{formatDecID(cell.probability, 2)}</span>
        <span
          className="risk-badge"
          style={{
            background: stop.badgeBg,
            color: stop.badgeInk,
            borderColor: stop.badgeBorder,
          }}
        >
          {stop.label}
        </span>
      </div>

      <div className="step-meter" aria-hidden="true">
        {STOPS.map((s) => {
          const isCurrent = s.key === stop.key;
          return (
            <div
              key={s.key}
              className="step-seg"
              style={
                isCurrent
                  ? { background: s.barColor, borderColor: s.barColor }
                  : undefined
              }
            />
          );
        })}
      </div>

      {(stats || cellLonLat) && (
        <div className="inspector-meta-line num">
          {stats && (
            <>
              <span>
                Urutan #{formatIntID(rankIdx)} dari {formatIntID(stats.total)}
              </span>
              <span className="inspector-dot">·</span>
              <span>Rata-rata {formatDecID(stats.avg, 2)}</span>
            </>
          )}
          {cellLonLat && (
            <>
              {stats && <span className="inspector-dot">·</span>}
              <span>{formatGeoPair(cellLonLat[0], cellLonLat[1])}</span>
            </>
          )}
        </div>
      )}

      {explainState.showSkeleton && <ExplainSkeleton />}

      {explainState.data && (
        <div className="explain-section">
          <div className="explain-head">
            <span className="eyebrow">Pemicu Utama</span>
            {explainState.data.source && (
              <span className="source-tag">{formatSourceLabel(explainState.data.source)}</span>
            )}
          </div>
          <div className="explain-list">
            {explainState.data.factors.map((f) => (
              <div key={f.key}>
                <div className="explain-row">
                  <span className="explain-name" title={f.label}>
                    {f.label}
                  </span>
                  {f.valueText && <span className="explain-val num">{f.valueText}</span>}
                </div>
                {f.ratio !== null && (
                  <div className="explain-track">
                    <div
                      className={f.isNegative ? "explain-fill explain-fill--neg" : "explain-fill"}
                      style={{ width: `${Math.round(f.ratio * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <button type="button" className="inspector-ask-btn" onClick={() => onAskCell(cell)}>
        <span>Tanya soal sel ini</span>
      </button>
    </aside>
  );
}

/* -------------------------------------------------------------------------
   Dashboard Utama
   ------------------------------------------------------------------------- */

export default function Dashboard() {
  const [health, setHealth] = useState(null);
  const [meta, setMeta] = useState(null);
  const [cells, setCells] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [selected, setSelected] = useState(null);
  const [activeTier, setActiveTier] = useState(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showAllRegions, setShowAllRegions] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);

  const stageRef = useRef(null);
  const gpuLayerRef = useRef(null);
  const outlinePathRef = useRef(null);
  const hoverRectRef = useRef(null);
  const hoverTooltipRef = useRef(null);
  const tooltipSwatchRef = useRef(null);
  const tooltipScoreRef = useRef(null);
  const tooltipTierRef = useRef(null);
  const tooltipSubRef = useRef(null);
  const coordReadoutRef = useRef(null);

  const [stageSize, setStageSize] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1366,
    h: typeof window !== "undefined" ? window.innerHeight : 768,
  }));
  /* Simpan hanya kamera final hasil commit; interaksi drag/wheel berjalan 60fps via ref + translate3d */
  const [userCamera, setUserCamera] = useState(null);
  const committedCamRef = useRef(null);
  const liveCamRef = useRef(null);
  const dragRafRef = useRef(0);
  const wheelRafRef = useRef(0);
  const wheelCommitTimerRef = useRef(0);
  const hoverRafRef = useRef(0);
  const hoverPointerRef = useRef({ x: 0, y: 0, active: false });
  const lastHoveredCellRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const dragRef = useRef({
    active: false,
    pointerId: null,
    captured: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    didDrag: false,
  });

  /* Explainability (/api/explainability/{cell_idx}) dengan cache & AbortController */
  const explainCacheRef = useRef(new Map());
  const [explainState, setExplainState] = useState({ data: null, showSkeleton: false });

  /* Floating AI Command Bar (/api/ask) */
  const inputRef = useRef(null);
  const askAbortRef = useRef(null);
  const [askContextCell, setAskContextCell] = useState(null);
  const [question, setQuestion] = useState("");
  const [lastAsked, setLastAsked] = useState("");
  const [answer, setAnswer] = useState(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);

  const proj = useProjection(meta);
  const mapLoading = !cells || !meta;
  const summaryLoading = !summary;
  const isInitialLoading = mapLoading || summaryLoading;

  const defaultCamera = useMemo(
    () =>
      proj
        ? clampCamera(
            computeDefaultCamera(proj, stageSize.w, stageSize.h, dockCollapsed),
            proj,
            stageSize.w,
            stageSize.h,
            dockCollapsed,
            computeDefaultCamera(proj, stageSize.w, stageSize.h, dockCollapsed)
          )
        : null,
    [proj, stageSize.w, stageSize.h, dockCollapsed]
  );
  const activeCam = useMemo(
    () =>
      userCamera
        ? clampCamera(userCamera, proj, stageSize.w, stageSize.h, dockCollapsed, defaultCamera)
        : defaultCamera,
    [userCamera, proj, stageSize.w, stageSize.h, dockCollapsed, defaultCamera]
  );

  const isMobileViewport = stageSize.w <= 900;
  const overscanPx = isMobileViewport ? 140 : 240;

  const spatialIndex = useMemo(
    () => (mapLoading ? null : buildCellSpatialIndex(proj, cells)),
    [mapLoading, proj, cells]
  );
  const spatialIndexRef = useRef(null);
  spatialIndexRef.current = spatialIndex;

  const hideHoverDOM = useCallback(() => {
    lastHoveredCellRef.current = null;
    if (hoverTooltipRef.current) {
      hoverTooltipRef.current.style.display = "none";
    }
    if (hoverRectRef.current) {
      hoverRectRef.current.style.display = "none";
    }
    if (stageRef.current && !dragRef.current.didDrag) {
      stageRef.current.style.cursor = "";
    }
  }, []);

  /* Sinkronkan committedCamRef & pertahankan delta live bila gesture drag/wheel masih aktif */
  useLayoutEffect(() => {
    committedCamRef.current = activeCam;
    const gpuEl = gpuLayerRef.current;
    if (
      activeCam &&
      liveCamRef.current &&
      (dragRef.current.didDrag || wheelCommitTimerRef.current)
    ) {
      const target = clampCamera(
        liveCamRef.current,
        proj,
        stageSize.w,
        stageSize.h,
        dockCollapsed,
        defaultCamera
      );
      liveCamRef.current = target;
      if (gpuEl && target) {
        const s = target.k / activeCam.k;
        const tx = target.tx + overscanPx - s * (activeCam.tx + overscanPx);
        const ty = target.ty + overscanPx - s * (activeCam.ty + overscanPx);
        gpuEl.style.willChange = "transform";
        gpuEl.style.transform =
          Math.abs(s - 1) < 1e-5
            ? `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`
            : `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
      }
      return;
    }

    liveCamRef.current = activeCam;
    if (gpuEl) {
      gpuEl.style.transform = "";
      gpuEl.style.willChange = "auto";
    }
  }, [activeCam, proj, stageSize.w, stageSize.h, dockCollapsed, defaultCamera, overscanPx]);

  useEffect(() => {
    return () => {
      if (dragRafRef.current) window.cancelAnimationFrame(dragRafRef.current);
      if (wheelRafRef.current) window.cancelAnimationFrame(wheelRafRef.current);
      if (hoverRafRef.current) window.cancelAnimationFrame(hoverRafRef.current);
      if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    if (reloadTick > 0) setRetrying(true);

    (async () => {
      try {
        const [h, m, p, s] = await Promise.all([
          getJSON("/api/health", { signal }),
          getJSON("/api/grid/meta", { signal }),
          getJSON("/api/predictions", { signal }),
          getJSON("/api/region-summary", { signal }),
        ]);
        if (signal.aborted) return;
        setHealth(h);
        setMeta(m);
        setCells(dedupe(p));
        setSummary(s);
        setError(null);
      } catch (e) {
        if (e?.name === "AbortError" || signal.aborted) return;
        setError(e.message || "Gagal memuat data");
      } finally {
        if (!signal.aborted) setRetrying(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const handleRetry = useCallback(() => {
    setError(null);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [error]);

  const resetCamera = useCallback(() => {
    if (wheelCommitTimerRef.current) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = 0;
    }
    if (wheelRafRef.current) {
      window.cancelAnimationFrame(wheelRafRef.current);
      wheelRafRef.current = 0;
    }
    if (gpuLayerRef.current) {
      gpuLayerRef.current.style.transform = "";
      gpuLayerRef.current.style.willChange = "auto";
    }
    setUserCamera(null);
  }, []);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setAskContextCell(selected);
  }, [selected]);

  /* Fetch /api/explainability/{cell_idx} + AbortController + cache + silent fallback */
  useEffect(() => {
    if (!selected) {
      setExplainState({ data: null, showSkeleton: false });
      return;
    }

    const cellId = selected.cell_idx;
    if (explainCacheRef.current.has(cellId)) {
      setExplainState({ data: explainCacheRef.current.get(cellId), showSkeleton: false });
      return;
    }

    const controller = new AbortController();
    setExplainState({ data: null, showSkeleton: false });

    const skTimer = window.setTimeout(() => {
      if (!controller.signal.aborted) {
        setExplainState((prev) => (prev.data ? prev : { data: null, showSkeleton: true }));
      }
    }, 180);

    (async () => {
      try {
        const res = await fetch(`${API}/api/explainability/${encodeURIComponent(cellId)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          /* Cache hanya bila endpoint memang 404/405/501; biarkan error 5xx dapat dicoba ulang */
          if (res.status === 404 || res.status === 405 || res.status === 501) {
            explainCacheRef.current.set(cellId, null);
          }
          if (!controller.signal.aborted) setExplainState({ data: null, showSkeleton: false });
          return;
        }
        const raw = await res.json();
        const normalized = normalizeExplainability(raw);
        explainCacheRef.current.set(cellId, normalized);
        if (!controller.signal.aborted) {
          setExplainState({ data: normalized, showSkeleton: false });
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setExplainState({ data: null, showSkeleton: false });
        }
      } finally {
        window.clearTimeout(skTimer);
      }
    })();

    return () => {
      window.clearTimeout(skTimer);
      controller.abort();
    };
  }, [selected]);

  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        if (methodologyOpen) {
          setMethodologyOpen(false);
        } else if (inInput) {
          document.activeElement.blur();
        } else if (asking || answer || askError) {
          askAbortRef.current?.abort();
          askAbortRef.current = null;
          setAsking(false);
          setAnswer(null);
          setAskError(null);
        } else if (selected) {
          setSelected(null);
        }
        return;
      }
      if (methodologyOpen) return;

      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (e.key === "/" && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [methodologyOpen, asking, answer, askError, selected]);

  const regionStats = useMemo(() => {
    const map = new Map();
    if (!cells) return map;
    for (const c of cells) {
      let entry = map.get(c.region);
      if (!entry) {
        entry = { sum: 0, validCount: 0, total: 0, items: [] };
        map.set(c.region, entry);
      }
      if (typeof c.probability === "number" && Number.isFinite(c.probability)) {
        entry.sum += c.probability;
        entry.validCount += 1;
      }
      entry.total += 1;
      entry.items.push(c);
    }
    for (const [name, entry] of map.entries()) {
      entry.items.sort((a, b) => (b.probability ?? -Infinity) - (a.probability ?? -Infinity));
      map.set(name, {
        total: entry.total,
        avg: entry.validCount > 0 ? entry.sum / entry.validCount : NaN,
        peakCell: entry.items[0],
        sortedIds: entry.items.map((i) => i.cell_idx),
      });
    }
    return map;
  }, [cells]);

  /* Hit-testing matematis O(1): koordinat base SVG (bx, by) -> indeks (col, row) grid */
  const hitTestAtClientPoint = useCallback(
    (clientX, clientY) => {
      const spatial = spatialIndexRef.current;
      const stageEl = stageRef.current;
      const cam = liveCamRef.current ?? committedCamRef.current;
      if (!spatial || !stageEl || !cam) return null;

      const rect = stageEl.getBoundingClientRect();
      const bx = (clientX - rect.left - cam.tx) / cam.k;
      const by = (clientY - rect.top - cam.ty) / cam.k;

      const col = Math.round((bx - spatial.bx0) / spatial.cellPx);
      const row = Math.round((by - spatial.by0) / spatial.cellPx);
      const half = spatial.cellPx * 0.52;

      let hit = spatial.lookup.get(packGridKey(col, row));
      if (!hit || Math.abs(bx - hit.bx) > half || Math.abs(by - hit.by) > half) {
        hit = null;
        for (let dr = -1; dr <= 1 && !hit; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const cand = spatial.lookup.get(packGridKey(col + dc, row + dr));
            if (cand && Math.abs(bx - cand.bx) <= half && Math.abs(by - cand.by) <= half) {
              hit = cand;
              break;
            }
          }
        }
      }
      if (!hit) return { entry: null, bx, by };

      const outlineEl = outlinePathRef.current;
      if (outlineEl && typeof outlineEl.isPointInFill === "function") {
        try {
          if (!outlineEl.isPointInFill(new DOMPoint(bx, by))) {
            return { entry: null, bx, by };
          }
        } catch {
          /* fallback aman bila DOMPoint tidak didukung */
        }
      }
      return { entry: hit, bx, by };
    },
    []
  );

  const zoomBy = useCallback(
    (factor, anchorX, anchorY) => {
      if (!defaultCamera || !proj) return;
      if (wheelCommitTimerRef.current) {
        window.clearTimeout(wheelCommitTimerRef.current);
        wheelCommitTimerRef.current = 0;
      }
      if (wheelRafRef.current) {
        window.cancelAnimationFrame(wheelRafRef.current);
        wheelRafRef.current = 0;
      }
      hideHoverDOM();
      const ax = anchorX ?? stageSize.w / 2;
      const ay = anchorY ?? stageSize.h / 2;
      const base = liveCamRef.current ?? committedCamRef.current ?? defaultCamera;
      const next = computeAnchoredZoomCamera(
        base,
        factor,
        ax,
        ay,
        proj,
        stageSize.w,
        stageSize.h,
        dockCollapsed,
        defaultCamera
      );
      liveCamRef.current = next;
      setUserCamera(next);
    },
    [defaultCamera, proj, stageSize.w, stageSize.h, dockCollapsed, hideHoverDOM]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el || mapLoading || !defaultCamera || !proj) return;
    const onWheel = (e) => {
      e.preventDefault();
      hideHoverDOM();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0014);

      const cur = liveCamRef.current ?? committedCamRef.current ?? defaultCamera;
      const next = computeAnchoredZoomCamera(
        cur,
        factor,
        mx,
        my,
        proj,
        stageSize.w,
        stageSize.h,
        dockCollapsed,
        defaultCamera
      );
      liveCamRef.current = next;

      if (!wheelRafRef.current) {
        wheelRafRef.current = window.requestAnimationFrame(() => {
          wheelRafRef.current = 0;
          const base = committedCamRef.current;
          const target = liveCamRef.current;
          const gpuEl = gpuLayerRef.current;
          if (!base || !target || !gpuEl) return;
          const s = target.k / base.k;
          const tx = target.tx + overscanPx - s * (base.tx + overscanPx);
          const ty = target.ty + overscanPx - s * (base.ty + overscanPx);
          const leftScreen = -overscanPx + tx;
          const topScreen = -overscanPx + ty;
          const rightScreen = leftScreen + (stageSize.w + overscanPx * 2) * s;
          const bottomScreen = topScreen + (stageSize.h + overscanPx * 2) * s;

          /* Rebase langsung bila zoom-out cepat mendekati tepi overscan agar tidak ada tepi kosong */
          if (
            leftScreen > 1 ||
            topScreen > 1 ||
            rightScreen < stageSize.w - 1 ||
            bottomScreen < stageSize.h - 1 ||
            s > 2.6
          ) {
            if (wheelCommitTimerRef.current) {
              window.clearTimeout(wheelCommitTimerRef.current);
              wheelCommitTimerRef.current = 0;
            }
            setUserCamera(target);
            return;
          }

          gpuEl.style.willChange = "transform";
          gpuEl.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
        });
      }

      if (wheelCommitTimerRef.current) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = 0;
        if (liveCamRef.current) {
          setUserCamera(liveCamRef.current);
        }
      }, WHEEL_COMMIT_DEBOUNCE_MS);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [
    mapLoading,
    defaultCamera,
    proj,
    stageSize.w,
    stageSize.h,
    dockCollapsed,
    overscanPx,
    hideHoverDOM,
  ]);

  const handlePointerDown = (e) => {
    if (mapLoading) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (dragRef.current.active) return;
    if (wheelCommitTimerRef.current) {
      window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = 0;
      if (liveCamRef.current) {
        setUserCamera(liveCamRef.current);
      }
    }
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      captured: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      didDrag: false,
    };
  };

  const handlePointerMove = (e) => {
    const d = dragRef.current;

    /* Jalur 1: Drag aktif -> murni GPU translate3d via rAF tanpa setState & tanpa hit-testing */
    if (d.active && e.pointerId === d.pointerId) {
      const totalDist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
      if (!d.didDrag && totalDist > DRAG_THRESHOLD_PX) {
        d.didDrag = true;
        hideHoverDOM();
        stageRef.current?.classList.add("map-stage--dragging");
        if (gpuLayerRef.current) {
          gpuLayerRef.current.style.willChange = "transform";
        }
        if (!d.captured && e.currentTarget.setPointerCapture) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            d.captured = true;
          } catch {
            /* abaikan */
          }
        }
      }

      if (d.didDrag) {
        const dx = e.clientX - d.lastX;
        const dy = e.clientY - d.lastY;
        d.lastX = e.clientX;
        d.lastY = e.clientY;

        const baseCam = committedCamRef.current ?? defaultCamera;
        const curLive = liveCamRef.current ?? baseCam;
        if (curLive && proj && defaultCamera) {
          liveCamRef.current = clampCamera(
            { ...curLive, tx: curLive.tx + dx, ty: curLive.ty + dy },
            proj,
            stageSize.w,
            stageSize.h,
            dockCollapsed,
            defaultCamera
          );
        }

        if (!dragRafRef.current) {
          dragRafRef.current = window.requestAnimationFrame(() => {
            dragRafRef.current = 0;
            const base = committedCamRef.current;
            const target = liveCamRef.current;
            const gpuEl = gpuLayerRef.current;
            if (!base || !target || !gpuEl) return;
            const offX = target.tx - base.tx;
            const offY = target.ty - base.ty;
            if (
              Math.abs(offX) <= overscanPx * 0.92 &&
              Math.abs(offY) <= overscanPx * 0.92 &&
              Math.abs(target.k - base.k) < 1e-6
            ) {
              gpuEl.style.transform = `translate3d(${offX.toFixed(2)}px, ${offY.toFixed(2)}px, 0)`;
            } else {
              setUserCamera(target);
            }
          });
        }
        return;
      }
    }

    /* Jalur 2: Hover pasif -> throttle rAF, update koordinat & tooltip langsung via DOM ref */
    if (mapLoading) return;
    hoverPointerRef.current = { x: e.clientX, y: e.clientY, active: true };
    if (!hoverRafRef.current) {
      hoverRafRef.current = window.requestAnimationFrame(() => {
        hoverRafRef.current = 0;
        if (dragRef.current.didDrag || !hoverPointerRef.current.active) return;

        const { x: cx, y: cy } = hoverPointerRef.current;
        const result = hitTestAtClientPoint(cx, cy);
        if (!result) return;

        /* Update readout koordinat pojok kanan bawah tanpa React setState */
        if (coordReadoutRef.current && proj?.baseToLonLat) {
          const [lon, lat] = proj.baseToLonLat(result.bx, result.by);
          coordReadoutRef.current.textContent = formatGeoPair(lon, lat);
          coordReadoutRef.current.style.display = "block";
        }

        const entry = result.entry;
        const spatial = spatialIndexRef.current;
        if (!entry || !spatial) {
          if (lastHoveredCellRef.current !== null) {
            hideHoverDOM();
          }
          return;
        }

        const cell = entry.cell;
        if (lastHoveredCellRef.current !== cell) {
          lastHoveredCellRef.current = cell;
          const stop = Object.hasOwn(byKey, cell.risk_level)
            ? byKey[cell.risk_level]
            : byKey.low;
          if (hoverRectRef.current) {
            const half = spatial.cellPx / 2;
            hoverRectRef.current.setAttribute("x", (entry.bx - half).toFixed(2));
            hoverRectRef.current.setAttribute("y", (entry.by - half).toFixed(2));
            hoverRectRef.current.setAttribute("width", spatial.cellPx.toFixed(2));
            hoverRectRef.current.setAttribute("height", spatial.cellPx.toFixed(2));
            hoverRectRef.current.style.display = "";
          }
          if (tooltipSwatchRef.current) {
            tooltipSwatchRef.current.style.background = stop.color;
          }
          if (tooltipScoreRef.current) {
            tooltipScoreRef.current.textContent = formatDecID(cell.probability, 2);
          }
          if (tooltipTierRef.current) {
            tooltipTierRef.current.textContent = stop.label;
          }
          if (tooltipSubRef.current) {
            tooltipSubRef.current.textContent = `${cell.region} · ${formatCellCode(cell.cell_idx, true)}`;
          }
          if (hoverTooltipRef.current) {
            hoverTooltipRef.current.style.display = "block";
          }
          if (stageRef.current) {
            stageRef.current.style.cursor = "pointer";
          }
        }

        if (hoverTooltipRef.current) {
          const tipX = Math.min(cx + 14, stageSize.w - 175);
          const tipY = Math.max(18, cy - 54);
          hoverTooltipRef.current.style.transform = `translate3d(${tipX}px, ${tipY}px, 0)`;
        }
      });
    }
  };

  const handlePointerUp = (e) => {
    const d = dragRef.current;
    if (!d.active || e.pointerId !== d.pointerId) return;
    if (d.captured && e.currentTarget.releasePointerCapture) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* abaikan */
      }
    }
    const wasDragging = d.didDrag;
    d.active = false;
    d.pointerId = null;
    d.captured = false;
    d.didDrag = false;
    stageRef.current?.classList.remove("map-stage--dragging");

    if (dragRafRef.current) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = 0;
    }

    if (wasDragging) {
      suppressClickUntilRef.current = performance.now() + 80;
      const target = liveCamRef.current;
      const base = committedCamRef.current;
      if (
        target &&
        (!base ||
          Math.abs(target.tx - base.tx) > 0.01 ||
          Math.abs(target.ty - base.ty) > 0.01 ||
          Math.abs(target.k - base.k) > 1e-6)
      ) {
        setUserCamera(target);
      } else if (gpuLayerRef.current) {
        gpuLayerRef.current.style.transform = "";
        gpuLayerRef.current.style.willChange = "auto";
      }
    }
  };

  const handleStageClick = useCallback(
    (e) => {
      if (mapLoading || dragRef.current.didDrag || performance.now() < suppressClickUntilRef.current) {
        return;
      }
      const result = hitTestAtClientPoint(e.clientX, e.clientY);
      setSelected(result?.entry ? result.entry.cell : null);
    },
    [mapLoading, hitTestAtClientPoint]
  );

  const focusRegion = useCallback(
    (name) => {
      const stat = regionStats.get(name);
      if (stat?.peakCell) {
        setSelected(stat.peakCell);
      }
    },
    [regionStats]
  );

  const handleFocusAskForCell = useCallback((cell) => {
    setAskContextCell(cell);
    inputRef.current?.focus();
  }, []);

  const closeAnswerPopover = useCallback(() => {
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    setAsking(false);
    setAnswer(null);
    setAskError(null);
  }, []);

  const submitAsk = async (overrideText) => {
    const q = (typeof overrideText === "string" ? overrideText : question).trim();
    if (!q) return;
    if (typeof overrideText === "string") setQuestion(overrideText);

    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;

    setAsking(true);
    setAskError(null);
    setLastAsked(q);
    try {
      const data = await getJSON("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          cell_idx: askContextCell?.cell_idx,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!data || typeof data.answer !== "string" || !data.answer.trim()) {
        throw new Error("Respons layanan tidak memuat teks jawaban.");
      }
      setAnswer(data);
    } catch (e) {
      if (e?.name === "AbortError" || controller.signal.aborted) return;
      setAnswer(null);
      setAskError(e.message || "Permintaan gagal");
    } finally {
      if (askAbortRef.current === controller) {
        askAbortRef.current = null;
        setAsking(false);
      }
    }
  };

  const viewBoxObj = useMemo(() => {
    if (!activeCam) return { vx: 0, vy: 0, vw: 640, vh: 617, padBase: 0 };
    return {
      vx: -activeCam.tx / activeCam.k,
      vy: -activeCam.ty / activeCam.k,
      vw: stageSize.w / activeCam.k,
      vh: stageSize.h / activeCam.k,
      padBase: overscanPx / activeCam.k,
    };
  }, [activeCam, stageSize.w, stageSize.h, overscanPx]);

  const scaleBar = useMemo(() => {
    if (!proj || !activeCam || !proj.crs.metersPerUnitX) return null;
    const pxPerMeter = (proj.scale / proj.crs.metersPerUnitX) * activeCam.k;
    if (!Number.isFinite(pxPerMeter) || pxPerMeter <= 0) return null;

    const exact50Px = 50000 * pxPerMeter;
    if (exact50Px >= 46 && exact50Px <= 148) {
      return { label: "50 km", widthPx: Math.round(exact50Px) };
    }
    const candidatesKm = [100, 50, 25, 10, 5, 2];
    for (const km of candidatesKm) {
      const px = km * 1000 * pxPerMeter;
      if (px >= 48 && px <= 140) {
        return { label: `${km} km`, widthPx: Math.round(px) };
      }
    }
    return null;
  }, [proj, activeCam]);

  const highRiskShareText = computeHighRiskShareText(summary);
  const rankingList = summary?.ranking ?? [];
  const visibleRanking = showAllRegions ? rankingList : rankingList.slice(0, 6);
  const promptChips = useMemo(() => buildPromptChips(askContextCell), [askContextCell]);

  const selectedBasePos = useMemo(() => {
    if (!selected || !proj) return null;
    return proj.toBase(selected.x, selected.y);
  }, [selected, proj]);

  const zoomLimits = useMemo(() => {
    if (!proj || !defaultCamera) return null;
    const bounds = proj.maxViewBounds;
    const boundsW = Math.max(1, bounds.maxBX - bounds.minBX);
    const boundsH = Math.max(1, bounds.maxBY - bounds.minBY);
    const minKForBounds = Math.max(stageSize.w / boundsW, stageSize.h / boundsH);
    const minK = Math.max(defaultCamera.fitK * 0.75, minKForBounds);
    const maxK = Math.max(minK, defaultCamera.fitK * 9);
    return { minK, maxK };
  }, [proj, defaultCamera, stageSize.w, stageSize.h]);

  const atMinZoom = Boolean(
    activeCam && zoomLimits && activeCam.k <= zoomLimits.minK + 1e-4
  );
  const atMaxZoom = Boolean(
    activeCam && zoomLimits && activeCam.k >= zoomLimits.maxK - 1e-4
  );
  const isDefaultView =
    !userCamera ||
    !activeCam ||
    !defaultCamera ||
    (Math.abs(activeCam.k - defaultCamera.k) < 1e-3 &&
      Math.hypot(activeCam.tx - defaultCamera.tx, activeCam.ty - defaultCamera.ty) < 0.5);
  const mobileStatus = provenance(health, error);

  return (
    <div className="viewport">
      {/* Header ringkas khusus mobile agar identitas & Metodologi langsung terlihat di atas peta */}
      <header className="mobile-brand-bar">
        <div>
          <div className="brand-title" style={{ fontSize: 14 }}>Karhutla Riau</div>
          <div className="brand-sub" style={{ fontSize: 11 }}>
            Prediksi {HORIZON_DAYS} Hari · Grid 5 km
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span className="status-top-meta" style={{ fontSize: 11 }}>
            <span className={`status-dot status-dot--${mobileStatus.tone}`} />
            <span>{mobileStatus.mode}</span>
          </span>
          <button
            type="button"
            className="methodology-trigger"
            onClick={() => setMethodologyOpen(true)}
            aria-label="Buka metodologi"
          >
            <IconInfo size={13.5} />
          </button>
        </div>
      </header>

      {/* ---- Floating Pill Status & Metodologi di Kanan-Atas + Kartu Inspektor ---- */}
      <div className="right-top-zone">
        <StatusMethodologyPill
          health={health}
          error={error}
          cellCount={cells ? cells.length : null}
          onOpenMethodology={() => setMethodologyOpen(true)}
          methodologyOpen={methodologyOpen}
        />

        {!error &&
          (selected ? (
            <CellInspector
              cell={selected}
              proj={proj}
              regionStats={regionStats}
              explainState={explainState}
              onClose={() => setSelected(null)}
              onAskCell={handleFocusAskForCell}
            />
          ) : (
            <DefaultSummaryCard summary={summary} />
          ))}
      </div>

      {error ? (
        <div className="error-overlay" role="alert">
          <div className="error-card">
            <div className="error-icon-wrap" aria-hidden="true">
              <IconRefresh size={16} />
            </div>
            <h1>Server sedang bersiap</h1>
            <p className="error-desc">
              Layanan prediksi kemungkinan baru aktif dari mode jeda, atau sambungan jaringan sedang
              terganggu. Tunggu beberapa detik lalu muat ulang.
            </p>
            <div className="error-actions">
              <button
                type="button"
                className="retry-btn"
                onClick={handleRetry}
                disabled={retrying}
              >
                <IconRefresh size={13.5} />
                <span>{retrying ? "Menghubungkan…" : "Muat ulang"}</span>
              </button>
            </div>

            {import.meta.env.DEV && (
              <details className="dev-diagnostics">
                <summary>Diagnostik lokal (mode pengembangan)</summary>
                <div className="dev-diagnostics-body">
                  <div className="num" style={{ fontSize: 11, marginBottom: 4 }}>
                    {API} · {error}
                  </div>
                  <div>
                    Pastikan backend lokal berjalan atau isi <span className="num">VITE_API_BASE</span>{" "}
                    pada berkas <span className="num">.env.local</span>, serta daftarkan origin ke{" "}
                    <span className="num">ALLOWED_ORIGINS</span>.
                  </div>
                </div>
              </details>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* ---- 1. Kanvas Peta Penuh 100vw x 100dvh (GPU Overscan Layer + 4-Path SVG) ---- */}
          <main
            className="map-stage"
            ref={stageRef}
            style={mapLoading ? { cursor: "default" } : undefined}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              hoverPointerRef.current.active = false;
              if (dragRef.current.active && !dragRef.current.captured) {
                dragRef.current.active = false;
                dragRef.current.pointerId = null;
              }
              hideHoverDOM();
              if (coordReadoutRef.current) {
                coordReadoutRef.current.style.display = "none";
              }
            }}
            onClick={handleStageClick}
          >
            <div
              ref={gpuLayerRef}
              className="map-gpu-layer"
              style={{
                left: -overscanPx,
                top: -overscanPx,
                width: stageSize.w + overscanPx * 2,
                height: stageSize.h + overscanPx * 2,
              }}
            >
              <svg
                className="map-svg"
                viewBox={`${viewBoxObj.vx - viewBoxObj.padBase} ${viewBoxObj.vy - viewBoxObj.padBase} ${viewBoxObj.vw + viewBoxObj.padBase * 2} ${viewBoxObj.vh + viewBoxObj.padBase * 2}`}
                data-viewport-box={`${viewBoxObj.vx} ${viewBoxObj.vy} ${viewBoxObj.vw} ${viewBoxObj.vh}`}
                role="img"
                aria-label={
                  mapLoading
                    ? "Memuat peta risiko kebakaran hutan dan lahan Provinsi Riau"
                    : "Peta risiko kebakaran hutan dan lahan Provinsi Riau, resolusi 5 kilometer"
                }
                aria-busy={mapLoading}
              >
                <ContextBasemapLayer proj={proj} />

                <GraticuleLayer
                  proj={proj}
                  vx={viewBoxObj.vx}
                  vy={viewBoxObj.vy}
                  vw={viewBoxObj.vw}
                  vh={viewBoxObj.vh}
                  padBase={viewBoxObj.padBase}
                  zoomRatio={activeCam ? activeCam.k / activeCam.fitK : 1}
                  stageW={stageSize.w}
                  stageH={stageSize.h}
                  hasRightCard={true}
                />

                {mapLoading ? (
                  <RiauSilhouetteSkeleton outlineD={proj.outlineD} />
                ) : (
                  <RiauCellsLayer
                    proj={proj}
                    spatial={spatialIndex}
                    activeTier={activeTier}
                    outlinePathRef={outlinePathRef}
                    hoverRectRef={hoverRectRef}
                  />
                )}

                {activeCam && <CartographicLabelsLayer proj={proj} pxToBase={1 / activeCam.k} />}

                {!mapLoading && selected && selectedBasePos && activeCam && (
                  <SelectedCellReticle
                    cx={selectedBasePos[0]}
                    cy={selectedBasePos[1]}
                    cellPx={proj.cellPx}
                    cellId={selected.cell_idx}
                    pxToBase={1 / activeCam.k}
                  />
                )}
              </svg>
            </div>

            {/* Tooltip hover kursor diperbarui langsung lewat DOM ref (0 setState saat pointermove) */}
            <div ref={hoverTooltipRef} className="hover-tooltip" style={{ display: "none" }}>
              <div className="hover-tooltip-top">
                <span className="hover-tooltip-score num">
                  <span ref={tooltipSwatchRef} className="hover-swatch" />
                  <span ref={tooltipScoreRef} />
                </span>
                <span ref={tooltipTierRef} className="hover-tooltip-tier" />
              </div>
              <div ref={tooltipSubRef} className="hover-tooltip-sub num" />
            </div>

            <div
              className={
                mapLoading ? "map-controls-zone is-loading-disabled" : "map-controls-zone"
              }
            >
              <div
                className="zoom-group matte-panel"
                role="group"
                aria-label="Kontrol zoom peta"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="zoom-btn"
                  onClick={() => zoomBy(1.32)}
                  disabled={mapLoading || atMaxZoom}
                  title="Perbesar peta"
                  aria-label="Perbesar peta"
                >
                  <IconPlus size={14} />
                </button>
                <button
                  type="button"
                  className="zoom-btn"
                  onClick={() => zoomBy(1 / 1.32)}
                  disabled={mapLoading || atMinZoom}
                  title="Perkecil peta"
                  aria-label="Perkecil peta"
                >
                  <IconMinus size={14} />
                </button>
                {!mapLoading && !isDefaultView && (
                  <button
                    type="button"
                    className="zoom-btn"
                    onClick={resetCamera}
                    title="Reset tampilan Provinsi Riau"
                    aria-label="Reset tampilan Provinsi Riau"
                  >
                    <IconReset size={14} />
                  </button>
                )}
              </div>

              {(scaleBar || proj.crs.hasGeoTransform) && (
                <div className="scale-readout">
                  {scaleBar && (
                    <div className="scale-bracket" style={{ width: `${scaleBar.widthPx}px` }}>
                      <div className="scale-bracket-labels num">
                        <span>0</span>
                        <span>{scaleBar.label}</span>
                      </div>
                      <div className="scale-bracket-line" aria-hidden="true" />
                    </div>
                  )}
                  {!mapLoading && proj.crs.hasGeoTransform && (
                    <div
                      ref={coordReadoutRef}
                      className="coord-text num"
                      style={{ display: "none" }}
                    />
                  )}
                </div>
              )}
            </div>
          </main>

          {/* Strip Skala Risiko Ringkas khusus Mobile (<= 900px), tepat di bawah area peta */}
          <section
            className={
              mapLoading ? "mobile-legend-strip is-loading-disabled" : "mobile-legend-strip"
            }
            aria-label="Skala risiko peta"
          >
            <div className="mobile-legend-bar-row">
              <span className="mobile-legend-bound num">0,00</span>
              <div className="mobile-legend-bar" aria-hidden="true">
                {STOPS.map((s) => (
                  <div
                    key={s.key}
                    onClick={() => !mapLoading && setActiveTier((cur) => (cur === s.key ? null : s.key))}
                    className={
                      activeTier && activeTier !== s.key
                        ? "legend-seg legend-seg--dim"
                        : "legend-seg"
                    }
                    style={{ flexGrow: s.to - s.from, background: s.color }}
                  />
                ))}
              </div>
              <span className="mobile-legend-bound num">1,00</span>
              {activeTier && (
                <button
                  type="button"
                  className="mobile-legend-reset"
                  disabled={mapLoading}
                  onClick={() => setActiveTier(null)}
                >
                  Reset
                </button>
              )}
            </div>

            <div className="mobile-legend-tiers" role="group" aria-label="Filter kelas risiko">
              {STOPS.map((s) => {
                const isActive = activeTier === s.key;
                const isDim = activeTier !== null && !isActive;
                return (
                  <button
                    type="button"
                    key={s.key}
                    disabled={mapLoading}
                    onClick={() => setActiveTier((cur) => (cur === s.key ? null : s.key))}
                    aria-pressed={isActive}
                    className={`mobile-tier-btn${isActive ? " mobile-tier-btn--active" : ""}${isDim ? " mobile-tier-btn--dim" : ""}`}
                  >
                    <span
                      className="mobile-tier-swatch"
                      style={{ background: s.color }}
                      aria-hidden="true"
                    />
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* ---- 2. Left Rail Zone: Brand Header + Sebaran Risiko + Risiko per Wilayah + Skala Risiko ---- */}
          <div className="left-rail-zone">
            <section className="left-dock matte-panel" aria-label="Panel risiko Karhutla Riau">
              <div className={dockCollapsed ? "brand-header" : "brand-header brand-header--expanded"}>
                <div>
                  <h1 className="brand-title">Karhutla Riau</h1>
                  <div className="brand-sub">Prediksi {HORIZON_DAYS} Hari · Grid 5 km</div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setDockCollapsed((c) => !c)}
                  title={dockCollapsed ? "Tampilkan panel risiko" : "Sembunyikan panel risiko"}
                  aria-label={dockCollapsed ? "Tampilkan panel risiko" : "Sembunyikan panel risiko"}
                  aria-expanded={!dockCollapsed}
                >
                  <IconChevron dir={dockCollapsed ? "down" : "up"} size={14} />
                </button>
              </div>

              {(!dockCollapsed || isMobileViewport) && (
                <>
                  <div className="section-label-row">
                    <span className="eyebrow">Sebaran Risiko</span>
                    {summaryLoading ? (
                      <SkeletonBlock w={48} h={10} />
                    ) : (
                      <span className="section-meta num">
                        {formatIntID(summary.total_cells)} sel
                      </span>
                    )}
                  </div>

                  {summaryLoading ? (
                    <SummarySkeleton />
                  ) : (
                    <div className="kpi-row">
                      <div className="kpi-col">
                        <div
                          className="kpi-num num"
                          title={`${formatIntID(summary.high_risk_cells)} dari ${formatIntID(summary.total_cells)} sel`}
                        >
                          {formatIntID(summary.high_risk_cells)}
                        </div>
                        <div className="kpi-label">Tinggi ke atas</div>
                      </div>
                      <div className="kpi-col">
                        <div className="kpi-num num">
                          {formatIntID(summary.predicted_hotspots)}
                        </div>
                        <div className="kpi-label">Sangat tinggi</div>
                      </div>
                      <div className="kpi-col">
                        <div className="kpi-num num">{highRiskShareText}</div>
                        <div className="kpi-label">Dari total sel</div>
                      </div>
                    </div>
                  )}

                  <div className="rank-head">
                    <span className="eyebrow">Risiko per Wilayah</span>
                    <span className="section-meta">Rata-rata</span>
                  </div>

                  <div className="rank-scroll">
                    {summaryLoading ? (
                      <RankingSkeleton rows={6} />
                    ) : (
                      <div className="rank-list">
                        {visibleRanking.map((r, idx) => {
                          const stop = stopForScore(r.avg_score);
                          const isRegionActive = selected?.region === r.name;
                          const barPct = Math.max(6, Math.min(100, r.avg_score * 100));
                          return (
                            <button
                              type="button"
                              key={r.name}
                              onClick={() => focusRegion(r.name)}
                              className={isRegionActive ? "rank-item rank-item--active" : "rank-item"}
                            >
                              <span className="rank-row">
                                <span className="rank-name-wrap">
                                  <span className="rank-ord num">{idx + 1}</span>
                                  <span className="rank-name">{r.name}</span>
                                </span>
                                <span className="rank-score num">{formatDecID(r.avg_score, 2)}</span>
                              </span>
                              <span className="rank-track">
                                <span
                                  className="rank-fill"
                                  style={{
                                    width: `${barPct}%`,
                                    background: stop.barColor,
                                  }}
                                />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {summaryLoading ? (
                    <RankFooterSkeleton />
                  ) : (
                    rankingList.length > 6 && (
                      <div className="rank-footer">
                        <button
                          type="button"
                          className="rank-toggle-btn"
                          onClick={() => setShowAllRegions((v) => !v)}
                        >
                          <span>
                            {showAllRegions
                              ? "Ringkas daftar"
                              : `Lihat semua (${formatIntID(rankingList.length)})`}
                          </span>
                          <IconChevron dir={showAllRegions ? "up" : "down"} size={12} />
                        </button>
                      </div>
                    )
                  )}
                </>
              )}
            </section>

            {/* Skala Risiko & Filter Klik */}
            <section className="legend-dock matte-panel" aria-label="Skala risiko dan filter peta">
              <div className="legend-head">
                <span className="eyebrow">Skala Risiko</span>
                {activeTier && (
                  <button
                    type="button"
                    className="legend-reset"
                    onClick={() => setActiveTier(null)}
                    aria-label="Tampilkan semua tingkat risiko"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="legend-ticks num">
                {[0, 0.3, 0.5, 0.72, 1].map((t) => (
                  <span
                    key={t}
                    className="legend-tick"
                    style={{
                      left: `${t * 100}%`,
                      transform:
                        t === 0 ? "none" : t === 1 ? "translateX(-100%)" : "translateX(-50%)",
                    }}
                  >
                    {formatDecID(t, 2)}
                  </span>
                ))}
              </div>

              <div className="legend-bar" aria-hidden="true">
                {STOPS.map((s) => (
                  <div
                    key={s.key}
                    title={`${s.label} (${formatDecID(s.from, 2)}–${formatDecID(s.to, 2)})`}
                    onClick={() => setActiveTier((cur) => (cur === s.key ? null : s.key))}
                    className={
                      activeTier && activeTier !== s.key
                        ? "legend-seg legend-seg--dim"
                        : "legend-seg"
                    }
                    style={{ flexGrow: s.to - s.from, background: s.color }}
                  />
                ))}
              </div>

              <div className="legend-tiers" role="group" aria-label="Filter kelas risiko di peta">
                {STOPS.map((s) => {
                  const isActive = activeTier === s.key;
                  const isDim = activeTier !== null && !isActive;
                  return (
                    <button
                      type="button"
                      key={s.key}
                      onClick={() => setActiveTier((cur) => (cur === s.key ? null : s.key))}
                      aria-pressed={isActive}
                      className={`tier-btn${isActive ? " tier-btn--active" : ""}${isDim ? " tier-btn--dim" : ""}`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* ---- 3. Floating AI Command Bar (Tengah-Bawah, Solid Matte) ---- */}
          <section
            className={
              isInitialLoading ? "command-zone is-loading-disabled" : "command-zone"
            }
            aria-label="Asisten analisis data risiko"
            aria-busy={isInitialLoading}
          >
            {(asking || answer || askError) && (
              <div className="answer-popover matte-panel" role="status" aria-live="polite">
                <div className="answer-head">
                  <span className="answer-q" title={lastAsked}>
                    {lastAsked}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={closeAnswerPopover}
                    aria-label="Tutup panel jawaban"
                  >
                    <IconClose size={13} />
                  </button>
                </div>

                {asking && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "2px 0" }}>
                    <SkeletonBlock w="92%" h={11} />
                    <SkeletonBlock w="64%" h={11} />
                  </div>
                )}

                {!asking && askError && (
                  <>
                    <p className="answer-body answer-body--err">
                      Belum dapat memuat jawaban. Periksa sambungan jaringan lalu coba lagi.
                    </p>
                    <div className="answer-foot">
                      <span className="num" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                        {askError}
                      </span>
                    </div>
                  </>
                )}

                {!asking && answer && (
                  <>
                    <p className="answer-body">{answer.answer}</p>
                    {answer.source && (
                      <div className="answer-foot">
                        <span className="source-tag">{formatSourceLabel(answer.source)}</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="prompt-chips">
              {promptChips.map((chip) => (
                <button
                  type="button"
                  key={chip.label}
                  className="prompt-chip"
                  disabled={asking || isInitialLoading}
                  onClick={() => submitAsk(chip.query)}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="command-bar">
              {askContextCell && (
                <span
                  className="context-pill"
                  title={`Konteks aktif: ${formatCellCode(askContextCell.cell_idx, true)} · ${askContextCell.region}`}
                >
                  <span className="context-pill-text">
                    {formatCellCode(askContextCell.cell_idx, true)} · {askContextCell.region}
                  </span>
                  <button
                    type="button"
                    className="context-pill-close"
                    onClick={() => setAskContextCell(null)}
                    aria-label="Lepas konteks sel dari pertanyaan"
                  >
                    <IconClose size={10} />
                  </button>
                </span>
              )}

              <input
                ref={inputRef}
                className="command-input"
                value={question}
                disabled={isInitialLoading}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitAsk()}
                placeholder="Tanya soal risiko karhutla Riau..."
                aria-label="Tanya soal risiko karhutla Riau"
              />

              <span className="kbd-hint" aria-hidden="true">
                /
              </span>

              <button
                type="button"
                className="command-submit"
                onClick={() => submitAsk()}
                disabled={isInitialLoading || asking || !question.trim()}
              >
                {asking ? "…" : "Tanya"}
              </button>
            </div>
          </section>
        </>
      )}

      {methodologyOpen && <MethodologyModal onClose={() => setMethodologyOpen(false)} />}
    </div>
  );
}
