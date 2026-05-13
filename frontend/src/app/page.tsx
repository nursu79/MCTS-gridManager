"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import MCTSViz from "../components/MCTSViz";
import GridDashboard from "../components/GridDashboard";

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

interface TreeNode {
  id: string;
  name: string;
  visits: number;
  avg_reward: number;
  ucb1: number;
  depth: number;
  children: TreeNode[];
  state?: any;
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

// ─── Palette ───
const PALETTE = {
  background: "#111D13",
  primary: "#A1CCA5",
  secondary: "#415D43",
  accent: "#7FB285",
  text: "#E8F5E9",
  gold: "#FFD700",
  danger: "#FF4444",
  warning: "#FFA500",
};

const WS_URL = "ws://localhost:8000/ws/mcts";

export default function App() {
  // ─── State ───
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [gridState, setGridState] = useState<GridState>({
    battery_level: 250,
    battery_percent: 50,
    solar_output: 0,
    wind_output: 30,
    grid_price: 0.12,
    city_demand: 35,
    hour_of_day: 0,
    profit: 0,
    blackouts: 0,
  });

  const [treeData, setTreeData] = useState<TreeNode | null>(null);
  const [selectionPath, setSelectionPath] = useState<string[]>([]);
  const [backpropPath, setBackpropPath] = useState<string[]>([]);
  const [iteration, setIteration] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [bestAction, setBestAction] = useState<string | null>(null);
  const [chaosFactor, setChaosFactor] = useState(1.0);
  const [ucbHistory, setUcbHistory] = useState<UCBDataPoint[]>([]);
  const [snapshots, setSnapshots] = useState<FourLoopSnapshot[]>([]);
  const [selectedNode, setSelectedNode] = useState<TreeNode | null>(null);

  const ucbHistoryRef = useRef<UCBDataPoint[]>([]);
  const snapshotsRef = useRef<FourLoopSnapshot[]>([]);

  const addSnapshot = useCallback((snap: FourLoopSnapshot) => {
    snapshotsRef.current = [...snapshotsRef.current.slice(-50), snap];
    setSnapshots(snapshotsRef.current);
  }, []);

  // ─── Message Handler ───
  const handleMessage = useCallback((msg: any) => {
    switch (msg.type) {
      case "connected":
        console.log("Server:", msg.message);
        break;

      case "state_update":
      case "decision":
        setGridState(msg.new_state);
        if (msg.type === "decision") {
          setBestAction(msg.best_action);
          setIsSearching(false);
        }
        break;

      case "selection":
        setSelectionPath(msg.path_ids || []);
        setIteration(msg.iteration);
        addSnapshot({
          phase: "selection",
          iteration: msg.iteration,
          details: `UCB1 selected path with ${msg.path?.length || 0} nodes`,
          timestamp: Date.now(),
        });
        break;

      case "expansion":
        setIteration(msg.iteration);
        addSnapshot({
          phase: "expansion",
          iteration: msg.iteration,
          details: `Expanded node: ${msg.new_node?.action || "unknown"}`,
          timestamp: Date.now(),
        });
        break;

      case "rollout":
        setIteration(msg.iteration);
        addSnapshot({
          phase: "rollout",
          iteration: msg.iteration,
          details: `Rollout reward: ${msg.reward} over ${msg.depth}h`,
          timestamp: Date.now(),
        });
        break;

      case "backprop":
        setBackpropPath(msg.path_ids || []);
        setIteration(msg.iteration);
        // Clear backprop path after animation
        setTimeout(() => setBackpropPath([]), 800);
        addSnapshot({
          phase: "backprop",
          iteration: msg.iteration,
          details: `Propagated reward ${msg.reward} up ${msg.path_ids?.length || 0} nodes`,
          timestamp: Date.now(),
        });
        break;

      case "iteration":
        setIteration(msg.iteration);
        if (msg.best_ucb !== undefined) {
          // Approximate exploit/explore split for visualization
          const exploit = msg.best_ucb * 0.6;
          const explore = msg.best_ucb * 0.4;
          const point: UCBDataPoint = {
            iteration: msg.iteration,
            exploit,
            explore,
            ucb1: msg.best_ucb,
          };
          ucbHistoryRef.current = [...ucbHistoryRef.current.slice(-100), point];
          setUcbHistory(ucbHistoryRef.current);
        }
        break;

      case "tree_data":
        setTreeData(msg.tree);
        break;

      case "complete":
        setIsSearching(false);
        setBestAction(msg.best_action);
        if (msg.tree_summary) {
          addSnapshot({
            phase: "backprop",
            iteration: msg.iteration || 0,
            details: `Search complete: ${msg.tree_summary.total_nodes} nodes, best action: ${msg.best_action}`,
            timestamp: Date.now(),
          });
        }
        // Request full tree
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "get_tree" }));
        }
        break;

      case "paused":
        setIsPaused(true);
        break;

      case "resumed":
        setIsPaused(false);
        break;

      case "stopped":
        setIsSearching(false);
        setIsPaused(false);
        break;

      case "config_updated":
        setChaosFactor(msg.chaos_factor);
        break;

      case "error":
        console.error("Server error:", msg.message);
        break;
    }
  }, [ws, addSnapshot]);

  // ─── WebSocket Connection ───
  const lastHandler = useRef(handleMessage);
  useEffect(() => {
    lastHandler.current = handleMessage;
  }, [handleMessage]);

  useEffect(() => {
    const socket = new WebSocket(WS_URL);

    socket.onopen = () => {
      console.log("🌐 WebSocket connected");
      setConnected(true);
      setWs(socket);
    };

    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      lastHandler.current(msg);
    };

    socket.onclose = () => {
      console.log("🔌 WebSocket disconnected");
      setConnected(false);
      setWs(null);
    };

    socket.onerror = (err) => {
      console.error("WebSocket error:", err);
    };

    return () => {
      socket.close();
    };
  }, []);

  // ─── Actions ───
  const startSearch = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      setIsSearching(true);
      setBestAction(null);
      setUcbHistory([]);
      ucbHistoryRef.current = [];
      setSnapshots([]);
      snapshotsRef.current = [];
      ws.send(JSON.stringify({ type: "start_search" }));
    }
  }, [ws]);

  const pauseSearch = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "pause" }));
    }
  }, [ws]);

  const resumeSearch = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "resume" }));
    }
  }, [ws]);

  const stopSearch = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "stop" }));
      setIsSearching(false);
      setIsPaused(false);
    }
  }, [ws]);

  const resetGrid = useCallback(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "action", action: "reset" }));
    }
    setGridState({
      battery_level: 250,
      battery_percent: 50,
      solar_output: 0,
      wind_output: 30,
      grid_price: 0.12,
      city_demand: 35,
      hour_of_day: 0,
      profit: 0,
      blackouts: 0,
    });
    setTreeData(null);
    setBestAction(null);
    setIteration(0);
    setUcbHistory([]);
    setSnapshots([]);
  }, [ws]);

  const handleChaosChange = useCallback((val: number) => {
    setChaosFactor(val);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "chaos", value: val }));
    }
  }, [ws]);

  const handleNodeClick = useCallback((node: TreeNode) => {
    setSelectedNode(node);
  }, []);

  // ─── Render ───
  return (
    <div
      style={{
        minHeight: "100vh",
        background: PALETTE.background,
        color: PALETTE.text,
        fontFamily: "'Segoe UI', system-ui, sans-serif",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header */}
      <header
        style={{
          padding: "16px 24px",
          borderBottom: `1px solid ${PALETTE.secondary}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "rgba(17, 29, 19, 0.95)",
          backdropFilter: "blur(10px)",
          position: "sticky",
          top: 0,
          zIndex: 100,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              background: `linear-gradient(135deg, ${PALETTE.primary}, ${PALETTE.secondary})`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "20px",
            }}
          >
            🌿
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: "20px",
                fontWeight: "bold",
                color: PALETTE.primary,
                fontFamily: "monospace",
                letterSpacing: "1px",
              }}
            >
              MCTS STRATEGIC GRID MANAGER
            </h1>
            <p style={{ margin: 0, fontSize: "11px", color: PALETTE.accent, fontFamily: "monospace" }}>
              Monte Carlo Tree Search for Sustainable Energy Distribution
            </p>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 12px",
              borderRadius: "20px",
              background: connected ? "rgba(161, 204, 165, 0.2)" : "rgba(255, 68, 68, 0.2)",
              border: `1px solid ${connected ? PALETTE.primary : "#FF4444"}`,
            }}
          >
            <span
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: connected ? PALETTE.primary : "#FF4444",
                animation: connected ? "pulse 2s infinite" : "none",
              }}
            />
            <span style={{ fontSize: "11px", fontFamily: "monospace", color: connected ? PALETTE.primary : "#FF4444" }}>
              {connected ? "LIVE" : "OFFLINE"}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        style={{
          display: "flex",
          flex: 1,
          gap: "16px",
          padding: "16px",
          overflow: "hidden",
        }}
      >
        {/* Left: Tree Visualization */}
        <div style={{ flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", gap: "12px" }}>
          <div
            style={{
              padding: "8px 16px",
              background: "rgba(65, 93, 67, 0.2)",
              borderRadius: "8px",
              border: `1px solid ${PALETTE.secondary}`,
              fontSize: "12px",
              fontFamily: "monospace",
              color: PALETTE.accent,
            }}
          >
            🧠 THE LIVING BRAIN — Radial MCTS Decision Tree | Click nodes to inspect imagined futures
          </div>
          <MCTSViz
            treeData={treeData}
            selectionPath={selectionPath}
            backpropPath={backpropPath}
            iteration={iteration}
            isPaused={isPaused}
            onNodeClick={handleNodeClick}
            chaosFactor={chaosFactor}
          />
        </div>

        {/* Right: Dashboard Container */}
        <div 
          className="no-scrollbar"
          style={{ 
            flex: "0 0 540px",
            maxWidth: "540px",
            height: "100%", 
            overflowY: "auto", 
            overflowX: "hidden",
            display: "flex", 
            flexDirection: "column",
            borderLeft: `1px solid ${PALETTE.secondary}40`,
            paddingLeft: "24px"
          }}
        >
          <GridDashboard
            gridState={gridState}
            ucbHistory={ucbHistory}
            snapshots={snapshots}
            chaosFactor={chaosFactor}
            onChaosChange={handleChaosChange}
            onStartSearch={startSearch}
            onStop={stopSearch}
            onReset={resetGrid}
            isSearching={isSearching}
            isPaused={isPaused}
            iteration={iteration}
            bestAction={bestAction}
          />
        </div>
      </main>

      {/* Selected Node Inspector (Snapshot Mode) */}
      {selectedNode && (
        <div
          style={{
            position: "fixed",
            bottom: "20px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(17, 29, 19, 0.98)",
            border: `2px solid ${PALETTE.gold}`,
            borderRadius: "12px",
            padding: "20px",
            minWidth: "400px",
            maxWidth: "600px",
            zIndex: 200,
            boxShadow: `0 0 30px ${PALETTE.gold}40`,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <span style={{ color: PALETTE.gold, fontWeight: "bold", fontFamily: "monospace", fontSize: "14px" }}>
              🔍 NODE INSPECTOR — {selectedNode.name.toUpperCase()}
            </span>
            <button
              onClick={() => setSelectedNode(null)}
              style={{
                background: "none",
                border: "none",
                color: PALETTE.text,
                fontSize: "18px",
                cursor: "pointer",
              }}
            >
              ✕
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontFamily: "monospace", fontSize: "12px" }}>
            <div style={{ color: PALETTE.accent }}>Node ID:</div>
            <div style={{ color: PALETTE.text }}>{selectedNode.id}</div>
            <div style={{ color: PALETTE.accent }}>Visits (n):</div>
            <div style={{ color: PALETTE.text }}>{selectedNode.visits}</div>
            <div style={{ color: PALETTE.accent }}>Avg Reward (w/n):</div>
            <div style={{ color: PALETTE.primary }}>{selectedNode.avg_reward.toFixed(4)}</div>
            <div style={{ color: PALETTE.accent }}>UCB1 Score:</div>
            <div style={{ color: PALETTE.gold }}>{selectedNode.ucb1.toFixed(4)}</div>
            <div style={{ color: PALETTE.accent }}>Depth:</div>
            <div style={{ color: PALETTE.text }}>{selectedNode.depth}</div>
            <div style={{ color: PALETTE.accent }}>Children:</div>
            <div style={{ color: PALETTE.text }}>{selectedNode.children?.length || 0}</div>
          </div>
          {selectedNode.state && (
            <>
              <hr style={{ borderColor: PALETTE.secondary, margin: "12px 0" }} />
              <div style={{ color: PALETTE.gold, fontSize: "12px", fontWeight: "bold", marginBottom: "8px", fontFamily: "monospace" }}>
                📍 IMAGINED FUTURE STATE
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", fontFamily: "monospace", fontSize: "11px" }}>
                {Object.entries(selectedNode.state).map(([key, val]) => (
                  <React.Fragment key={key}>
                    <div style={{ color: PALETTE.accent }}>{key}:</div>
                    <div style={{ color: PALETTE.text }}>{String(val)}</div>
                  </React.Fragment>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* CSS Animations */}
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateX(-10px); }
          to { opacity: 1; transform: translateX(0); }
        }
        ::-webkit-scrollbar { display: none; }
        * { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
