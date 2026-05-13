"use client";

import React, { useEffect, useRef } from "react";
import * as d3 from "d3";

// ─── Palette ───
const PALETTE = {
  background: "#111D13",
  primary: "#A1CCA5",
  secondary: "#415D43",
  accent: "#7FB285",
  text: "#E8F5E9",
  danger: "#FF4444",
  warning: "#FFA500",
  gold: "#FFD700",
};

// ─── Types ───
interface GridState {
  battery_level: number;
  battery_percent: number;
  solar_output: number;
  wind_output: number;
  grid_price: number;
  city_demand: number;
  hour_of_day: number;
  profit: number;
  blackouts: number;
}

interface UCBDataPoint {
  iteration: number;
  exploit: number;
  explore: number;
  ucb1: number;
}

interface FourLoopSnapshot {
  phase: "selection" | "expansion" | "rollout" | "backprop";
  iteration: number;
  details: string;
  timestamp: number;
}

interface GridDashboardProps {
  gridState: GridState;
  ucbHistory: UCBDataPoint[];
  snapshots: FourLoopSnapshot[];
  chaosFactor: number;
  onChaosChange: (val: number) => void;
  onStartSearch: () => void;
  onStop: () => void;
  onReset: () => void;
  isSearching: boolean;
  isPaused: boolean;
  iteration: number;
  bestAction: string | null;
}

// ─── GAUGE COMPONENT ───
function Gauge({
  value,
  max,
  label,
  unit,
  color,
  sublabel,
}: {
  value: number;
  max: number;
  label: string;
  unit: string;
  color: string;
  sublabel?: string;
}) {
  const percent = Math.min(100, Math.max(0, (value / max) * 100));
  const radius = 45;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percent / 100) * circumference;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "12px",
        background: "rgba(65, 93, 67, 0.2)",
        borderRadius: "12px",
        border: `1px solid ${PALETTE.secondary}`,
        minWidth: "140px",
      }}
    >
      <svg width="110" height="110" viewBox="0 0 110 110">
        {/* Background ring */}
        <circle
          cx="55"
          cy="55"
          r={radius}
          fill="none"
          stroke={PALETTE.secondary}
          strokeWidth="8"
          opacity="0.3"
        />
        {/* Value ring */}
        <circle
          cx="55"
          cy="55"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 55 55)"
          style={{ transition: "stroke-dashoffset 0.5s ease-out" }}
        />
        {/* Center text */}
        <text
          x="55"
          y="50"
          textAnchor="middle"
          fill={PALETTE.text}
          fontSize="16"
          fontWeight="bold"
          fontFamily="monospace"
        >
          {value.toFixed(1)}
        </text>
        <text
          x="55"
          y="65"
          textAnchor="middle"
          fill={PALETTE.accent}
          fontSize="10"
          fontFamily="monospace"
        >
          {unit}
        </text>
      </svg>
      <div style={{ color: PALETTE.primary, fontSize: "12px", fontWeight: "bold", marginTop: "4px" }}>
        {label}
      </div>
      {sublabel && (
        <div style={{ color: PALETTE.accent, fontSize: "10px" }}>{sublabel}</div>
      )}
    </div>
  );
}

// ─── UCB1 MONITOR GRAPH ───
function UCBMonitor({ history }: { history: UCBDataPoint[] }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current || history.length < 2) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const margin = { top: 10, right: 10, bottom: 30, left: 40 };
    const width = 400 - margin.left - margin.right;
    const height = 200 - margin.top - margin.bottom;

    const g = svg
      .append("g")
      .attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3
      .scaleLinear()
      .domain(d3.extent(history, (d) => d.iteration) as [number, number])
      .range([0, width]);

    const y = d3
      .scaleLinear()
      .domain([0, d3.max(history, (d) => Math.max(d.exploit, d.explore, d.ucb1))! * 1.1])
      .range([height, 0]);

    // Grid lines
    g.append("g")
      .attr("transform", `translate(0,${height})`)
      .call(d3.axisBottom(x).ticks(5))
      .attr("color", PALETTE.secondary);

    g.append("g").call(d3.axisLeft(y).ticks(5)).attr("color", PALETTE.secondary);

    // Exploitation line
    const exploitLine = d3
      .line<UCBDataPoint>()
      .x((d) => x(d.iteration))
      .y((d) => y(d.exploit))
      .curve(d3.curveMonotoneX);

    g.append("path")
      .datum(history)
      .attr("fill", "none")
      .attr("stroke", PALETTE.primary)
      .attr("stroke-width", 2)
      .attr("d", exploitLine);

    // Exploration line
    const exploreLine = d3
      .line<UCBDataPoint>()
      .x((d) => x(d.iteration))
      .y((d) => y(d.explore))
      .curve(d3.curveMonotoneX);

    g.append("path")
      .datum(history)
      .attr("fill", "none")
      .attr("stroke", PALETTE.gold)
      .attr("stroke-width", 2)
      .attr("stroke-dasharray", "4,4")
      .attr("d", exploreLine);

    // UCB1 line
    const ucbLine = d3
      .line<UCBDataPoint>()
      .x((d) => x(d.iteration))
      .y((d) => y(d.ucb1))
      .curve(d3.curveMonotoneX);

    g.append("path")
      .datum(history)
      .attr("fill", "none")
      .attr("stroke", PALETTE.accent)
      .attr("stroke-width", 1.5)
      .attr("opacity", 0.7)
      .attr("d", ucbLine);

    // Legend
    const legend = g.append("g").attr("transform", `translate(${width - 80}, 10)`);
    [
      { color: PALETTE.primary, label: "Exploit", dash: "none" },
      { color: PALETTE.gold, label: "Explore", dash: "4,4" },
      { color: PALETTE.accent, label: "UCB1", dash: "none" },
    ].forEach((item, i) => {
      legend
        .append("line")
        .attr("x1", 0)
        .attr("y1", i * 14)
        .attr("x2", 15)
        .attr("y2", i * 14)
        .attr("stroke", item.color)
        .attr("stroke-width", 2)
        .attr("stroke-dasharray", item.dash);
      legend
        .append("text")
        .attr("x", 20)
        .attr("y", i * 14 + 4)
        .text(item.label)
        .attr("fill", PALETTE.text)
        .attr("font-size", "9px")
        .attr("font-family", "monospace");
    });
  }, [history]);

  return (
    <div
      style={{
        background: "rgba(65, 93, 67, 0.2)",
        borderRadius: "12px",
        border: `1px solid ${PALETTE.secondary}`,
        padding: "12px",
      }}
    >
      <div
        style={{
          color: PALETTE.primary,
          fontSize: "13px",
          fontWeight: "bold",
          fontFamily: "monospace",
          marginBottom: "8px",
        }}
      >
        📊 UCB1 Monitor — Exploration vs Exploitation
      </div>
      <svg ref={svgRef} width="400" height="200" />
    </div>
  );
}

// ─── FOUR LOOPS SIDEBAR ───
function FourLoopsSidebar({ snapshots }: { snapshots: FourLoopSnapshot[] }) {
  const phaseColors: Record<string, string> = {
    selection: PALETTE.primary,
    expansion: PALETTE.gold,
    rollout: PALETTE.accent,
    backprop: "#FF6B6B",
  };

  const phaseIcons: Record<string, string> = {
    selection: "🔍",
    expansion: "🌱",
    rollout: "🎲",
    backprop: "⚡",
  };

  return (
    <div
      className="no-scrollbar"
      style={{
        flex: 1,
        background: "rgba(0, 0, 0, 0.2)",
        borderRadius: "12px",
        border: `1px solid ${PALETTE.secondary}`,
        position: "relative",
        overflowY: "auto",
        padding: "0 12px 12px 12px",
        display: "flex",
        flexDirection: "column",
        maxHeight: "300px",
      }}
    >
      <div
        style={{
          position: "sticky",
          top: 0,
          background: "rgba(17, 29, 19, 0.95)",
          padding: "12px 0",
          color: PALETTE.gold,
          fontWeight: "bold",
          fontSize: "14px",
          fontFamily: "monospace",
          zIndex: 5,
          borderBottom: `1px solid ${PALETTE.secondary}40`,
          marginBottom: "12px",
        }}
      >
        🔄 Four Loops Snapshot
      </div>
      {snapshots.length === 0 && (
        <div style={{ color: PALETTE.accent, fontSize: "11px", fontStyle: "italic" }}>
          Start search to see the four loops in action...
        </div>
      )}
      {snapshots.slice(-20).map((snap, i) => (
        <div
          key={i}
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "8px",
            padding: "6px 8px",
            marginBottom: "4px",
            borderRadius: "6px",
            background: "rgba(17, 29, 19, 0.5)",
            borderLeft: `3px solid ${phaseColors[snap.phase]}`,
            fontSize: "11px",
            fontFamily: "monospace",
            animation: "fadeIn 0.3s ease-out",
          }}
        >
          <span style={{ fontSize: "14px" }}>{phaseIcons[snap.phase]}</span>
          <div style={{ flex: 1 }}>
            <div style={{ color: phaseColors[snap.phase], fontWeight: "bold" }}>
              {snap.phase.toUpperCase()} — Iter #{snap.iteration}
            </div>
            <div style={{ color: PALETTE.text, opacity: 0.8, wordBreak: "break-all" }}>{snap.details}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── MAIN DASHBOARD ───
export default function GridDashboard({
  gridState,
  ucbHistory,
  snapshots,
  chaosFactor,
  onChaosChange,
  onStartSearch,
  onStop,
  onReset,
  isSearching,
  iteration,
  bestAction,
}: GridDashboardProps) {
  const totalRenewable = gridState.solar_output + gridState.wind_output;
  const isDeficit = gridState.city_demand > totalRenewable + gridState.battery_level * 0.5;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "16px",
        padding: "0 0 24px 0",
        background: PALETTE.background,
        width: "100%",
        overflowX: "hidden",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `1px solid ${PALETTE.secondary}`,
          paddingBottom: "12px",
        }}
      >
        <div>
          <div
            style={{
              color: PALETTE.primary,
              fontSize: "18px",
              fontWeight: "bold",
              fontFamily: "monospace",
            }}
          >
            🏙️ GRID HUD
          </div>
          <div style={{ color: PALETTE.accent, fontSize: "11px" }}>
            Hour {gridState.hour_of_day}:00 | Iteration #{iteration}
          </div>
        </div>
        <div
          style={{
            padding: "4px 12px",
            borderRadius: "20px",
            background: isSearching ? PALETTE.primary : PALETTE.secondary,
            color: PALETTE.background,
            fontSize: "11px",
            fontWeight: "bold",
            fontFamily: "monospace",
          }}
        >
          {isSearching ? "🧠 THINKING..." : "⏹ IDLE"}
        </div>
      </div>

      {/* Gauges Row */}
      <div style={{ display: "flex", gap: "16px", justifyContent: "center", flexWrap: "wrap", marginBottom: "8px" }}>
        <Gauge
          value={gridState.battery_percent}
          max={100}
          label="BATTERY"
          unit="%"
          color={gridState.battery_percent < 20 ? PALETTE.danger : gridState.battery_percent < 50 ? PALETTE.warning : PALETTE.primary}
          sublabel={`${gridState.battery_level.toFixed(0)} kWh`}
        />
        <Gauge
          value={totalRenewable}
          max={150}
          label="RENEWABLES"
          unit="kW"
          color={PALETTE.accent}
          sublabel={`☀️${gridState.solar_output.toFixed(0)} | 💨${gridState.wind_output.toFixed(0)}`}
        />
        <Gauge
          value={gridState.city_demand}
          max={150}
          label="DEMAND"
          unit="kW"
          color={isDeficit ? PALETTE.danger : PALETTE.primary}
        />
        <Gauge
          value={gridState.grid_price * 100}
          max={25}
          label="GRID PRICE"
          unit="¢/kWh"
          color={gridState.grid_price > 0.15 ? PALETTE.warning : PALETTE.primary}
        />
        <Gauge
          value={Math.abs(gridState.profit)}
          max={100}
          label="PROFIT/LOSS"
          unit={gridState.profit >= 0 ? "+$" : "-$"}
          color={gridState.profit >= 0 ? PALETTE.primary : PALETTE.danger}
        />
        <Gauge
          value={gridState.blackouts}
          max={5}
          label="BLACKOUTS"
          unit="fails"
          color={gridState.blackouts > 0 ? PALETTE.danger : PALETTE.primary}
        />
      </div>

      {/* Action / Reward Row */}
      <div
        style={{
          display: "flex",
          gap: "16px",
          justifyContent: "space-between",
          alignItems: "stretch",
          minHeight: "80px"
        }}
      >
        <div
          style={{
            flex: 1,
            padding: "16px",
            background: "rgba(161, 204, 165, 0.05)",
            borderRadius: "12px",
            border: `1px solid ${PALETTE.secondary}40`,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center"
          }}
        >
          <div style={{ color: PALETTE.accent, fontSize: "11px", fontFamily: "monospace", marginBottom: "4px" }}>
            LATEST DECISION DATA
          </div>
          <div style={{ color: PALETTE.text, fontSize: "14px", fontFamily: "monospace" }}>
            Step Profit: <span style={{ color: (gridState.profit >= 0 ? PALETTE.primary : PALETTE.danger)}}>{gridState.profit >= 0 ? "+" : ""}${gridState.profit.toFixed(2)}</span>
          </div>
        </div>

        {bestAction && (
          <div
            style={{
              flex: 1.2,
              padding: "16px",
              background: "rgba(255, 215, 0, 0.1)",
              borderRadius: "12px",
              border: `2px solid ${PALETTE.gold}`,
              boxShadow: `0 0 20px ${PALETTE.gold}20`,
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              textAlign: "center",
              animation: "pulse 2s infinite"
            }}
          >
            <div style={{ color: PALETTE.gold, fontSize: "11px", fontWeight: "bold", fontFamily: "monospace", marginBottom: "4px" }}>
              🏆 BEST ACTION
            </div>
            <div
              style={{
                color: PALETTE.gold,
                fontSize: "18px",
                fontWeight: "bold",
                fontFamily: "monospace",
                letterSpacing: "1px"
              }}
            >
              {bestAction.toUpperCase().replace(/_/g, " ")}
            </div>
          </div>
        )}
      </div>

      {/* UCB1 Monitor */}
      <UCBMonitor history={ucbHistory} />

      {/* Weather Chaos Slider */}
      <div
        style={{
          background: "rgba(65, 93, 67, 0.2)",
          borderRadius: "12px",
          border: `1px solid ${PALETTE.secondary}`,
          padding: "12px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "8px",
          }}
        >
          <span style={{ color: PALETTE.primary, fontSize: "13px", fontWeight: "bold", fontFamily: "monospace" }}>
            🌪️ Weather Chaos Factor
          </span>
          <span
            style={{
              color: chaosFactor > 2 ? PALETTE.danger : chaosFactor > 1 ? PALETTE.warning : PALETTE.primary,
              fontSize: "14px",
              fontWeight: "bold",
              fontFamily: "monospace",
            }}
          >
            {chaosFactor.toFixed(1)}x
          </span>
        </div>
        <input
          type="range"
          min="0.1"
          max="5.0"
          step="0.1"
          value={chaosFactor}
          onChange={(e) => onChaosChange(parseFloat(e.target.value))}
          style={{
            width: "100%",
            accentColor: PALETTE.primary,
            cursor: "pointer",
          }}
        />
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            color: PALETTE.accent,
            fontSize: "10px",
            marginTop: "4px",
          }}
        >
          <span>Calm (0.1)</span>
          <span>Normal (1.0)</span>
          <span>Storm (5.0)</span>
        </div>
        <div style={{ color: PALETTE.accent, fontSize: "10px", marginTop: "6px", fontStyle: "italic" }}>
          Higher chaos = more exploration needed = deeper search trees
        </div>
      </div>

      {/* Four Loops Sidebar */}
      <FourLoopsSidebar snapshots={snapshots} />

      {/* Action Controls */}
      <div style={{ display: "flex", gap: "12px", marginTop: "16px" }}>
        {isSearching ? (
          <button
            onClick={onStop}
            style={{
              flex: 1,
              padding: "12px",
              background: PALETTE.danger,
              border: "none",
              borderRadius: "8px",
              color: "white",
              fontWeight: "bold",
              cursor: "pointer",
              transition: "transform 0.1s",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
            }}
          >
            ⏹ STOP SIMULATION
          </button>
        ) : (
          <button
            onClick={onStartSearch}
            style={{
              flex: 2,
              padding: "12px",
              background: PALETTE.primary,
              border: "none",
              borderRadius: "8px",
              color: PALETTE.background,
              fontWeight: "bold",
              cursor: "pointer",
              transition: "transform 0.1s",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
            }}
          >
            ▶ START MCTS SEARCH
          </button>
        )}
        <button
          onClick={onReset}
          style={{
            flex: isSearching ? 0.4 : 1,
            padding: "12px",
            background: "none",
            border: `1px solid ${PALETTE.danger}`,
            borderRadius: "8px",
            color: PALETTE.danger,
            fontSize: "12px",
            fontWeight: "bold",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "4px",
          }}
        >
          ↺ RESET
        </button>
      </div>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
