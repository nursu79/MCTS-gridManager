# 🌿 MCTS Strategic Grid Manager

> **Monte Carlo Tree Search for Real-Time Sustainable Energy Distribution**

A professional-grade simulation demonstrating why MCTS is the perfect algorithm for high-uncertainty environments like sustainable energy grids. Every visual element serves the purpose of explaining the Four Loops of the algorithm.

---

## 📋 Table of Contents

1. [Problem Statement](#-problem-statement)
2. [Why MCTS Is The Perfect Fit](#-why-mcts-is-the-perfect-fit)
3. [The Four Loops](#-the-four-loops)
4. [Architecture](#-architecture)
5. [Quick Start](#-quick-start)
6. [Features](#-features)

---

## 🎯 Problem Statement

Modern sustainable energy grids face a fundamental challenge: **uncertainty at every layer**. Unlike traditional fossil-fuel grids where generation is dispatchable and predictable, renewable grids operate in a stochastic environment where:

| Uncertainty Source | Impact | Time Scale |
|---|---|---|
| **Solar Output** | Cloud cover drops output 70% in seconds | Seconds to hours |
| **Wind Output** | Gusts and lulls follow chaotic dynamics | Minutes to hours |
| **City Demand** | Weather, economic activity, human behavior | Hours |
| **Grid Prices** | Supply-demand swings create volatile arbitrage | 15-min intervals |

The state space is enormous: battery level (continuous), solar/wind output (continuous), grid price (continuous), demand (continuous), and time-of-day (discrete). The action space requires simultaneous decisions on four interdependent operations. This is not a problem solvable by lookup tables or simple heuristics.

---

## 🧠 Why MCTS Is The Perfect Fit

### 1. Anytime Algorithm Property
MCTS can be interrupted at any point and still return the best decision found so far. In a real-time grid controller where decisions must be made every 15 minutes, this is critical — the algorithm adapts its search depth to available compute.

### 2. Handles Enormous State Spaces Without Exhaustive Search
Energy grids have effectively infinite state combinations. MCTS avoids exploring every possibility by adaptively focusing compute on the most promising branches. It doesn't need a complete model of the world — just the ability to simulate forward.

### 3. Natural Exploration-Exploitation Balance via UCB1
The UCB1 formula `UCB1(i) = X̄ᵢ + c√(ln(N)/nᵢ)` mathematically balances:
- **Exploitation**: Trusting actions that have historically performed well (high average reward)
- **Exploration**: Trying actions with insufficient data (high uncertainty term)

### 4. Stochastic Rollouts Model Weather Chaos
MCTS's simulation phase uses random sampling to estimate state values. By injecting weather variance into rollouts, the algorithm naturally learns robust policies that work across many possible futures — not just the expected one.

### 5. Proven in High-Uncertainty Domains
MCTS has demonstrated superior performance in domains with uncertainty, achieving 91% of expert policy reward while using only 30% of the budget in renewable energy planning scenarios. It outperformed static optimization models which collapsed under non-linear noise.

---

## 🔁 The Four Loops

### Loop 1: SELECTION — "Where should I look next?"
Starting from the root, traverse down the tree using **UCB1** at each node. The algorithm favors nodes with high average reward (exploitation) AND nodes with few visits (exploration). This creates a "living" path that shifts as knowledge accumulates.

### Loop 2: EXPANSION — "What new possibility should I consider?"
When selection reaches a leaf node that isn't terminal, add child nodes representing unexamined actions: **POWER_CITY**, **STORE_ENERGY**, **SELL_TO_GRID**, or **BUY_FROM_GRID**.

### Loop 3: SIMULATION (ROLLOUT) — "What might happen if I do this?"
From the newly expanded node, run a fast random simulation forward in time (e.g., 24 hours) using a stochastic weather model. This provides a rough estimate of the state's potential value without requiring expensive computation.

### Loop 4: BACKPROPAGATION — "What did I learn?"
Propagate result totals back up the tree. If a rollout resulted in a blackout, that path is penalized. If it resulted in profit, the path is reinforced.

---

## 🏗️ Architecture

```
mcts-grid-manager/
├── engine/
│   ├── grid_env.py          # Stochastic weather + grid simulation
│   └── mcts_core.py         # Custom MCTS core implementation
├── api/
│   └── main.py              # FastAPI + WebSocket streaming layer
├── frontend/
│   ├── src/app/page.tsx     # Main dashboard orchestrator
│   ├── src/components/
│   │   ├── MCTSViz.tsx      # D3.js radial decision tree
│   │   └── GridDashboard.tsx# HUD gauges + UCB monitor
└── README.md
```

---

## 🚀 Quick Start

### Backend (Python)
```bash
# Set path and start API
export PYTHONPATH=$PYTHONPATH:.
python3 api/main.py
```

### Frontend (Next.js)
```bash
cd frontend
npm install && npm run dev
```

---

## ✨ Key Features

### "The Living Brain" (Visual MCTS)
- **Real-Time Paths**: Glowing Celadon paths highlight the current UCB1-favored strategy during live search.
- **Node Inspection**: Pause the simulation to inspect any node's "Imagined Future" and statistical weight.
- **Dynamic Pruning**: Auto-manages memory to keep the tree visualization fluid even at deep search horizons.

### High-Fidelity HUD
- **Exploration Monitor**: Live UCB1 graph showing the mathematical tension between exploring new paths and exploiting known ones.
- **Stochastic Controls**: A "Weather Chaos" slider that directly increases the entropy of the simulator, forcing the AI into deeper exploration cycles.
- **Performance Gauges**: Real-time circular gauges for Battery, Profit, Blackouts, and Grid Market dynamics.

---

## 📚 References

- Browne et al. (2012). "A Survey of Monte Carlo Tree Search Methods"
- Silver et al. (2016). "Mastering the game of Go with deep neural networks and tree search"
- Karnan et al. (2024). "Optimizing Renewable Energy Management with Monte Carlo Tree Search"

## 📄 License

MIT License — Built for educational and research purposes.