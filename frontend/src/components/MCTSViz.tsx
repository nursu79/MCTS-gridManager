"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import * as d3 from "d3";

// ─── Palette ───
const PALETTE = {
  background: "#111D13",      // Carbon
  primary: "#A1CCA5",         // Celadon (highlights)
  secondary: "#415D43",       // Hunter Green
  accent: "#7FB285",          // Light green
  text: "#E8F5E9",            // Light text
  blackout: "#FF4444",        // Red for failures
  gold: "#FFD700",            // UCB highlight
};

// ─── Types ───
interface TreeNode {
  id: string;
  name: string;
  visits: number;
  avg_reward: number;
  ucb1: number;
  depth: number;
  children: TreeNode[];
  state?: {
    battery?: number;
    solar?: number;
    wind?: number;
    price?: number;
    demand?: number;
    hour?: number;
    profit?: number;
  };
  x?: number;
  y?: number;
}

interface MCTSVizProps {
  treeData: TreeNode | null;
  selectionPath: string[];
  backpropPath: string[];
  iteration: number;
  isPaused: boolean;
  onNodeClick: (node: TreeNode) => void;
  chaosFactor: number;
}

// ─── Constants ───
const DEFAULT_WIDTH = 900;
const DEFAULT_HEIGHT = 900;

export default function MCTSViz({
  treeData,
  selectionPath,
  backpropPath,
  iteration,
  isPaused,
  onNodeClick,
  chaosFactor,
}: MCTSVizProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT });

  // ─── Resize Handling ───
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      if (entries[0]) {
        const { width, height } = entries[0].contentRect;
        setDimensions({ width, height });
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const { width, height } = dimensions;
  const radius = Math.min(width, height) / 2 - 30;

  // ─── D3 Setup ───
  useEffect(() => {
    if (!svgRef.current || !treeData) return;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    // Background
    svg
      .attr("width", width)
      .attr("height", height)
      .style("background", `radial-gradient(circle at center, ${PALETTE.secondary}20 0%, ${PALETTE.background} 90%)`);

    // Capture current transform OR initialize if it's the first time
    const currentTransform = d3.zoomTransform(svg.node() as any);
    
    const g = svg.append("g").attr("transform", currentTransform.toString());

    // Zoom behavior
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event) => {
        g.attr("transform", event.transform.toString());
      });

    svg.call(zoom);

    // Center the tree
    const treeGroup = g
      .append("g")
      .attr("transform", `translate(${width / 2},${height / 2})`);

    // ─── Radial Tree Layout ───
    const treeLayout = d3
      .tree<TreeNode>()
      .size([2 * Math.PI, radius])
      .separation((a, b) => (a.parent === b.parent ? 1.2 : 2.5));

    const root = d3.hierarchy<TreeNode>(treeData);
    treeLayout(root);

    // ─── Links (Curved) ───
    const linkGenerator = d3
      .linkRadial<d3.HierarchyPointLink<TreeNode>, d3.HierarchyPointNode<TreeNode>>()
      .angle((d) => d.x)
      .radius((d) => d.y);

    const links = treeGroup
      .selectAll(".link")
      .data(root.links())
      .enter()
      .append("path")
      .attr("class", "link")
      .attr("d", linkGenerator as any)
      .attr("fill", "none")
      .attr("stroke", (d) => selectionPath.includes(d.target.data.id) ? PALETTE.primary : PALETTE.secondary)
      .attr("stroke-width", (d) => selectionPath.includes(d.target.data.id) ? 3 : 1.5)
      .attr("opacity", (d) => selectionPath.includes(d.target.data.id) ? 1 : 0.4);

    // ─── Nodes ───
    const nodes = treeGroup
      .selectAll(".node")
      .data(root.descendants())
      .enter()
      .append("g")
      .attr("class", "node")
      .attr(
        "transform",
        (d) => `rotate(${(d.x * 180) / Math.PI - 90}) translate(${d.y},0)`
      )
      .style("cursor", "pointer")
      .on("click", (event, d) => {
        event.stopPropagation();
        onNodeClick(d.data);
      });

    // Node circles
    nodes
      .append("circle")
      .attr("r", (d) => {
        const visits = d.data.visits || 1;
        return Math.max(4, Math.min(20, Math.sqrt(visits) * 2));
      })
      .attr("fill", (d) => {
        if (backpropPath.includes(d.data.id)) return PALETTE.gold;
        if (selectionPath.includes(d.data.id)) return PALETTE.primary;
        if (d.data.avg_reward === 0) return PALETTE.blackout;
        return PALETTE.secondary;
      })
      .attr("stroke", (d) => {
        if (selectionPath.includes(d.data.id)) return PALETTE.primary;
        return PALETTE.accent;
      })
      .attr("stroke-width", (d) =>
        selectionPath.includes(d.data.id) ? 3 : 1.5
      )
      .attr("opacity", 0.9)
      .transition()
      .duration(300)
      .ease(d3.easeCubicOut);

    // Glow effect for selection path
    nodes
      .filter((d) => selectionPath.includes(d.data.id))
      .append("circle")
      .attr("r", (d) => {
        const visits = d.data.visits || 1;
        return Math.max(6, Math.min(24, Math.sqrt(visits) * 2.5));
      })
      .attr("fill", "none")
      .attr("stroke", PALETTE.primary)
      .attr("stroke-width", 2)
      .attr("opacity", 0.4)
      .attr("class", "glow-ring")
      .transition()
      .duration(800)
      .attr("opacity", 0)
      .transition()
      .duration(800)
      .attr("opacity", 0.4)
      .on("end", function repeat() {
        d3.select(this)
          .transition()
          .duration(800)
          .attr("opacity", 0)
          .transition()
          .duration(800)
          .attr("opacity", 0.4)
          .on("end", repeat);
      });

    // Node labels (action names) - Only show for high-visit nodes or selection path
    nodes
      .append("text")
      .attr("dy", "0.31em")
      .attr("x", (d) => (d.x < Math.PI === !d.children ? 10 : -10))
      .attr("text-anchor", (d) =>
        d.x < Math.PI === !d.children ? "start" : "end"
      )
      .attr("transform", (d) =>
        d.x >= Math.PI ? "rotate(180)" : "rotate(0)"
      )
      .text((d) => d.data.name)
      .attr("fill", PALETTE.text)
      .attr("font-size", "9px")
      .attr("font-family", "monospace")
      .attr("opacity", (d) => {
        if (selectionPath.includes(d.data.id)) return 1;
        if (d.depth! <= 1) return 0.8;
        if (d.data.visits > 50) return 0.6;
        return 0; // Hide others
      })
      .style("pointer-events", "none");

    // Visit count labels - Hide by default, show only on high-visit nodes
    nodes
      .append("text")
      .attr("dy", "1.5em")
      .attr("x", (d) => (d.x < Math.PI === !d.children ? 10 : -10))
      .attr("text-anchor", (d) =>
        d.x < Math.PI === !d.children ? "start" : "end"
      )
      .attr("transform", (d) =>
        d.x >= Math.PI ? "rotate(180)" : "rotate(0)"
      )
      .text((d) => `n=${d.data.visits}`)
      .attr("fill", PALETTE.accent)
      .attr("font-size", "7px")
      .attr("font-family", "monospace")
      .attr("opacity", (d) => {
        if (selectionPath.includes(d.data.id)) return 0.8;
        if (d.data.visits > 100) return 0.4;
        return 0;
      })
      .style("pointer-events", "none");

    // ─── Backpropagation Pulse Animation ───
    if (backpropPath.length > 0) {
      const pulseGroup = treeGroup.append("g").attr("class", "pulse-group");

      backpropPath.forEach((nodeId, idx) => {
        const node = root.descendants().find((d) => d.data.id === nodeId);
        if (!node) return;

        const angle = node.x;
        const radius = node.y;
        const x = radius * Math.cos(angle - Math.PI / 2);
        const y = radius * Math.sin(angle - Math.PI / 2);

        pulseGroup
          .append("circle")
          .attr("cx", x)
          .attr("cy", y)
          .attr("r", 4)
          .attr("fill", PALETTE.gold)
          .attr("opacity", 1)
          .transition()
          .delay(idx * 100)
          .duration(400)
          .attr("r", 25)
          .attr("opacity", 0)
          .remove();
      });
    }

    // ─── Center Info ───
    treeGroup
      .append("circle")
      .attr("r", 30)
      .attr("fill", PALETTE.background)
      .attr("stroke", PALETTE.primary)
      .attr("stroke-width", 2);

    treeGroup
      .append("text")
      .attr("text-anchor", "middle")
      .attr("dy", "-0.2em")
      .text(`#${iteration}`)
      .attr("fill", PALETTE.primary)
      .attr("font-size", "14px")
      .attr("font-weight", "bold")
      .attr("font-family", "monospace");

    treeGroup
      .append("text")
      .attr("text-anchor", "middle")
      .attr("dy", "1.2em")
      .text("MCTS")
      .attr("fill", PALETTE.accent)
      .attr("font-size", "9px")
      .attr("font-family", "monospace");

    // ─── Chaos Indicator Ring ───
    treeGroup
      .append("circle")
      .attr("class", "chaos-ring")
      .attr("r", 38)
      .attr("fill", "none")
      .attr("stroke", PALETTE.primary)
      .attr("stroke-width", 1)
      .attr("stroke-dasharray", `${chaosFactor * 100} ${238 - chaosFactor * 100}`)
      .attr("opacity", 0.5)
      .attr("transform", "rotate(-90)");

    // ─── Legend ───
    const legend = g
      .append("g")
      .attr("transform", `translate(20, ${height - 120})`);

    const legendItems = [
      { color: PALETTE.primary, label: "Selection Path" },
      { color: PALETTE.gold, label: "Backprop Pulse" },
      { color: PALETTE.secondary, label: "Explored Node" },
      { color: PALETTE.blackout, label: "Zero Reward" },
    ];

    legendItems.forEach((item, i) => {
      legend
        .append("circle")
        .attr("cx", 8)
        .attr("cy", i * 20 + 8)
        .attr("r", 6)
        .attr("fill", item.color);
      legend
        .append("text")
        .attr("x", 20)
        .attr("y", i * 20 + 12)
        .text(item.label)
        .attr("fill", PALETTE.text)
        .attr("font-size", "11px")
        .attr("font-family", "sans-serif");
    });
  }, [treeData, selectionPath, backpropPath, iteration, onNodeClick]);

  // Isolated update for Chaos Factor Ring
  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.select(".chaos-ring")
      .transition()
      .duration(200)
      .attr("stroke-dasharray", `${chaosFactor * 100} ${238 - chaosFactor * 100}`);
  }, [chaosFactor]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        background: PALETTE.background,
        borderRadius: "12px",
        overflow: "hidden",
        border: `1px solid ${PALETTE.secondary}`,
      }}
    >
      <svg ref={svgRef} />

      {/* Pause Overlay */}
      {isPaused && (
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(17, 29, 19, 0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: PALETTE.primary,
            fontSize: "24px",
            fontFamily: "monospace",
            fontWeight: "bold",
            zIndex: 20,
          }}
        >
          ⏸ SNAPSHOT MODE — CLICK NODES TO INSPECT
        </div>
      )}
      {/* Zoom Controls */}
      <div
        style={{
          position: "absolute",
          bottom: "20px",
          right: "20px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          zIndex: 30,
        }}
      >
        {[
          { label: "＋", action: () => d3.select(svgRef.current).transition().call(d3.zoom().scaleBy as any, 1.3) },
          { label: "－", action: () => d3.select(svgRef.current).transition().call(d3.zoom().scaleBy as any, 0.7) },
          { label: "↺", action: () => d3.select(svgRef.current).transition().call(d3.zoom().transform as any, d3.zoomIdentity) },
        ].map((btn, i) => (
          <button
            key={i}
            onClick={btn.action}
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "8px",
              background: "rgba(17, 29, 19, 0.9)",
              border: `1px solid ${PALETTE.secondary}`,
              color: PALETTE.primary,
              fontSize: "18px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            }}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}
