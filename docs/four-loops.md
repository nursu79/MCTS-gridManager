# The Four Loops of MCTS

> *"The algorithm that thinks by imagining thousands of futures"*

MCTS operates through four distinct phases that repeat in a cycle. Each iteration adds one "experience" to the tree. After thousands of iterations, the tree becomes a rich map of which actions work best in which states.

---

## Loop 1: SELECTION 🔍

### What Happens
Starting from the ROOT node, traverse down the tree using the **UCB1 formula** at each branching point. Pick the child with the highest UCB1 score.

### The Math
```
UCB1(child) = (total_reward / visits) + C × √(ln(parent_visits) / visits)
```

### Visual Analogy
Like a hiker choosing paths in a forest:
- **Exploitation**: "This path led to a waterfall before — let's check again"
- **Exploration**: "This path looks overgrown but might have a hidden cave"

### Grid Context
The AI is "thinking" about which energy strategy to investigate. It starts with historically profitable paths but occasionally ventures into untested territory.

### In Our Visualization
The selection path glows **Celadon green** (#A1CCA5) as it winds through the radial tree. You can see the path shift in real-time as the algorithm discovers better branches.

---

## Loop 2: EXPANSION 🌱

### What Happens
When selection reaches a leaf node (a state with unexplored actions), the algorithm **adds one new child node** representing an untried action.

### The Process
1. Pick one action from the leaf's `untried_actions` list
2. Apply that action to the leaf's state
3. Create a new node with the resulting state
4. Remove the action from `untried_actions`

### Visual Analogy
Like adding a new branch to a tree. The branch starts small (zero visits, zero reward) but will grow as simulations pass through it.

### Grid Context
The AI says: *"I've never tried 'sell to grid when battery is at 80% and solar is 60kW' — let me create a node for that possibility."*

### In Our Visualization
New nodes **"pop" into existence** with a smooth scale animation. The node starts as a small dot and grows as it accumulates visits.

---

## Loop 3: SIMULATION (ROLLOUT) 🎲

### What Happens
From the newly expanded node, run a **fast random simulation** forward in time (default: 24 hours). Actions during the rollout are chosen by a simple heuristic or purely randomly.

### The Weather Chaos
The rollout uses the `StochasticWeatherSimulator` with the current `chaos_factor`:
- Solar follows a seasonal baseline + Gaussian noise
- Wind is more erratic (higher variance)
- Demand follows diurnal patterns + random spikes
- Grid prices respond to supply-demand imbalance

### Why Random?
The rollout doesn't need to be optimal — it just needs to give a **rough estimate** of how good this branch is. Random playouts are computationally cheap and unbiased.

### Reward Structure
- **Blackout occurs**: Reward = 0 (terminal failure)
- **City powered successfully**: Reward = profit + stability_bonus
- **Stability bonus**: Higher battery level = more resilient grid

### Visual Analogy
Like a chess player mentally playing out a game from a position: "If I do this, then maybe they do that, then maybe..." — but fast and sloppy, just to get a gut feeling.

### Grid Context
The AI **imagines 24 hours of weather chaos** from this decision point. It sees solar panels cloud over, wind die down, demand spike during a heat wave. It learns which decisions survive the chaos.

---

## Loop 4: BACKPROPAGATION ⚡

### What Happens
The rollout's final reward is **propagated back up the tree**, updating statistics for every node on the selection path.

### The Update Rule
```
For each node in path (leaf → root):
    node.visits += 1
    node.total_reward += rollout_reward
```

### The Effect
- **Good rollouts** (high reward) boost the average reward of all nodes in the path
- **Bad rollouts** (low/zero reward) drag down the average
- Over thousands of iterations, high-quality paths accumulate higher averages

### Visual Analogy
Like a rumor spreading through a network. If someone at the edge of the network has good news, everyone along the path to the center hears about it.

### Grid Context
If a "sell to grid" decision in a particular state led to a blackout in the rollout, the entire path is penalized. The AI learns: *"Don't sell when battery is low and demand is high."*

### In Our Visualization
A **golden pulse wave** travels from the leaf back to the root. As it passes each node, the visit count (n) and average reward (w/n) update with smooth number transitions.

---

## The Complete Cycle

```
┌─────────────────────────────────────────────────────────┐
│  Iteration #1:                                          │
│    1. SELECT: Root → unexplored child (UCB1 = ∞)        │
│    2. EXPAND: Add "POWER_CITY" node                     │
│    3. ROLLOUT: Simulate 24h → blackout → reward = 0      │
│    4. BACKPROP: Root.visits=1, Root.reward=0             │
│                                                         │
│  Iteration #2:                                          │
│    1. SELECT: Root → other unexplored child (UCB1 = ∞)  │
│    2. EXPAND: Add "STORE_ENERGY" node                   │
│    3. ROLLOUT: Simulate 24h → profit $50 → reward = 65 │
│    4. BACKPROP: Root.visits=2, Root.reward=65           │
│                Child.visits=1, Child.reward=65          │
│                                                         │
│  Iteration #500:                                        │
│    1. SELECT: Root → "STORE_ENERGY" (high avg reward)   │
│    2. EXPAND: Add deeper child                          │
│    3. ROLLOUT: ...                                      │
│    4. BACKPROP: ...                                     │
└─────────────────────────────────────────────────────────┘
```

---

## Key Insight: Asymmetric Tree Growth

After thousands of iterations, the tree is **not balanced**. Some branches are explored deeply (because they showed promise early), while others remain shallow. This is the algorithm's intelligence:

- **Dense regions** = actions that historically work well → exploit
- **Sparse regions** = actions with insufficient data → explore if UCB1 demands it
- **Pruned regions** = actions that consistently fail → ignored

The tree becomes a **living map of grid wisdom**.

---

## The Weather Chaos Slider

Our "Weather Chaos" slider (0.1x to 5.0x) directly controls the variance in rollouts:

| Chaos Level | Rollout Variance | MCTS Behavior | Tree Appearance |
|-------------|------------------|---------------|-----------------|
| 0.1x | Low | Exploitation dominates | Thin, deep tree |
| 1.0x | Normal | Balanced | Balanced tree |
| 3.0x | High | Exploration dominates | Bushy, backtracking |
| 5.0x | Extreme | Deep exploration required | Dense, chaotic tree |

At high chaos, the MCTS is forced to **backtrack frequently** because rollouts from the same node produce wildly different results. The tree becomes a dense bush of possibilities — exactly what a robust grid controller needs for storm conditions.

---

## Summary

The Four Loops are not just an implementation detail — they are the **essence of how MCTS thinks**:

1. **Selection** = "Where should I look?" (UCB1 guidance)
2. **Expansion** = "What haven't I tried?" (novelty generation)
3. **Simulation** = "What might happen?" (future imagination)
4. **Backpropagation** = "What did I learn?" (knowledge accumulation)

Repeat 1,000 times. The result is not just a decision — it's a **tree of wisdom** that understands the stochastic nature of sustainable energy.
