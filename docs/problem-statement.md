# Problem Statement: The Stochastic Grid Challenge

## The Domain: Sustainable City Power Grids

Modern cities are transitioning to renewable energy sources — solar panels, wind turbines, and battery storage systems. Unlike traditional fossil-fuel power plants that can be dispatched on demand, renewable energy is **inherently stochastic** (random). The sun doesn't shine on command. The wind doesn't blow on schedule. And city demand fluctuates based on weather, economic activity, and millions of individual human decisions.

## The Core Problem

> **How do you distribute energy in real-time when both supply and demand are unpredictable?**

### State Space (S)
The grid state at any moment is defined by six continuous/discrete variables:

| Variable | Range | Why It Matters |
|----------|-------|--------------|
| Battery Level | 0–500 kWh | Energy buffer for gaps |
| Solar Output | 0–100 kW | Weather-dependent generation |
| Wind Output | 0–80 kW | Atmospheric chaos |
| Grid Price | $0.03–$0.50/kWh | Market volatility |
| City Demand | 20–150 kW | Human behavior patterns |
| Hour of Day | 0–23 | Diurnal cycles |

**Total state combinations**: Effectively infinite (continuous variables).

### Action Space (A)
At each timestep, the controller must choose ONE of four actions:

1. **POWER_CITY** — Use battery + renewables to meet demand directly
2. **STORE_ENERGY** — Send excess renewable energy to battery storage
3. **SELL_TO_GRID** — Sell excess energy back to grid when prices are high
4. **BUY_FROM_GRID** — Charge battery from grid when prices are low

### The Optimization Objective

**Maximize**: Cumulative profit + grid stability
**Subject to**: Zero blackouts (city demand must always be met)
**Under**: Stochastic weather, demand, and price evolution

## Why Classical Methods Fail

### Rule-Based Controllers
- Fixed thresholds ("sell when price > $0.20") are brittle
- Cannot adapt to novel weather patterns
- No concept of "looking ahead" — purely reactive

### Dynamic Programming (Value Iteration)
- Requires discretizing continuous state space
- Curse of dimensionality: 6D state → millions of discrete bins
- Converges to local optima in high-dimensional MDPs
- Cannot handle real-time decision pressure

### Model Predictive Control (MPC)
- Needs accurate weather forecasts (which don't exist beyond 6 hours)
- Deterministic optimization ignores tail risks
- Expensive to solve at 15-minute intervals

## What We Need

An algorithm that can:
1. **Handle enormous state spaces** without exhaustive search
2. **Balance exploration vs exploitation** naturally
3. **Simulate thousands of futures** to find robust policies
4. **Operate as an anytime algorithm** — return best decision found so far
5. **Learn from stochastic rollouts** without needing perfect models

**This is exactly what Monte Carlo Tree Search provides.**
