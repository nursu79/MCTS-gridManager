"""
mcts_core.py — Monte Carlo Tree Search Engine for Smart Grid
-------------------------------------------------------------
Total-order MCTS implementation from scratch. No external MCTS libraries.

Four Loops:
  1. SELECTION: UCB1 formula navigates the tree
  2. EXPANSION: Add new legal action nodes
  3. SIMULATION (ROLLOUT): Stochastic weather simulator plays virtual hours
  4. BACKPROPAGATION: Update w/n statistics with stability scores

WebSocket streaming: Every iteration emits selection path, rollout result,
and tree mutations for real-time visualization.
"""

import math
import random
import asyncio
import time
from dataclasses import dataclass, field
from typing import List, Dict, Optional, Tuple, Callable, Any
from copy import deepcopy
import uuid

from .grid_env import GridEnvironment, GridState, Action


# ============================================================================
# MCTS NODE
# ============================================================================

@dataclass
class MCTSNode:
    """A node in the MCTS search tree representing a grid state + action."""

    node_id: str = field(default_factory=lambda: str(uuid.uuid4())[:8])
    state: Optional[GridState] = None
    action: Optional[Action] = None          # Action that LED to this state
    parent: Optional['MCTSNode'] = None
    children: List['MCTSNode'] = field(default_factory=list)

    # MCTS statistics
    visits: int = 0
    total_reward: float = 0.0

    # Untried actions (for expansion)
    untried_actions: List[Action] = field(default_factory=list)

    # Visualization metadata
    depth: int = 0
    is_leaf: bool = True
    selection_count: int = 0  # How many times this node was in selection path

    def __post_init__(self):
        if self.parent:
            self.depth = self.parent.depth + 1

    @property
    def avg_reward(self) -> float:
        if self.visits == 0:
            return float('inf')  # Unexplored = infinite potential
        return self.total_reward / self.visits

    @property
    def is_fully_expanded(self) -> bool:
        return len(self.untried_actions) == 0

    @property
    def is_terminal(self) -> bool:
        """Terminal if blackout occurred or 24-hour horizon reached."""
        if self.state is None:
            return False
        return self.state.blackouts > 0 or self.state.hour_of_day >= 24

    def ucb1(self, exploration_constant: float = 1.41) -> float:
        """
        UCB1 = exploitation + exploration
        exploit = avg_reward
        explore = C * sqrt(ln(parent_visits) / visits)
        """
        if self.visits == 0:
            return float('inf')

        exploit = self.avg_reward

        if self.parent is None or self.parent.visits == 0:
            explore = 0
        else:
            explore = exploration_constant * math.sqrt(
                math.log(self.parent.visits) / self.visits
            )

        return exploit + explore

    def to_dict(self) -> Dict[str, Any]:
        """Serialize for WebSocket transmission."""
        return {
            "id": self.node_id,
            "action": self.action.value if self.action else "root",
            "visits": self.visits,
            "total_reward": round(self.total_reward, 2),
            "avg_reward": round(self.avg_reward, 2) if self.visits > 0 else "∞",
            "ucb1": round(self.ucb1(), 3) if self.visits > 0 else "∞",
            "depth": self.depth,
            "is_leaf": self.is_leaf,
            "children_count": len(self.children),
            "untried_count": len(self.untried_actions),
            "state": {
                "battery": round(self.state.battery_level, 1) if self.state else None,
                "solar": round(self.state.solar_output, 1) if self.state else None,
                "wind": round(self.state.wind_output, 1) if self.state else None,
                "price": round(self.state.grid_price, 3) if self.state else None,
                "demand": round(self.state.city_demand, 1) if self.state else None,
                "hour": self.state.hour_of_day if self.state else None,
                "profit": round(self.state.profit, 2) if self.state else None,
            } if self.state else None
        }


# ============================================================================
# TREE SNAPSHOT (for pause-and-inspect mode)
# ============================================================================

@dataclass
class TreeSnapshot:
    """Frozen tree state for inspection mode."""
    iteration: int
    timestamp: float
    root: Dict[str, Any]
    selection_path: List[str]  # node IDs
    rollout_result: float
    best_action: Optional[str]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "iteration": self.iteration,
            "timestamp": self.timestamp,
            "selection_path": self.selection_path,
            "rollout_result": round(self.rollout_result, 2),
            "best_action": self.best_action,
        }


# ============================================================================
# MCTS ENGINE
# ============================================================================

class MCTSEngine:
    """
    The core MCTS engine for sustainable grid management.

    Features:
    - Total-order tree search with UCB1 selection
    - Stochastic rollouts via GridEnvironment
    - WebSocket streaming of internal state
    - Tree pruning for memory management
    - Snapshot mode for pause-and-inspect
    """

    def __init__(
        self,
        env: GridEnvironment,
        exploration_constant: float = 1.41,
        max_iterations: int = 1000,
        rollout_depth: int = 24,
        max_tree_nodes: int = 5000,
        prune_threshold: int = 50,
    ):
        self.env = env
        self.C = exploration_constant
        self.max_iterations = max_iterations
        self.rollout_depth = rollout_depth
        self.max_tree_nodes = max_tree_nodes
        self.prune_threshold = prune_threshold

        self.root: Optional[MCTSNode] = None
        self.iteration: int = 0
        self.node_count: int = 0
        self.is_running: bool = False
        self.is_paused: bool = False

        # Callbacks for WebSocket streaming
        self.on_iteration: Optional[Callable] = None
        self.on_selection: Optional[Callable] = None
        self.on_expansion: Optional[Callable] = None
        self.on_rollout: Optional[Callable] = None
        self.on_backprop: Optional[Callable] = None
        self.on_complete: Optional[Callable] = None

        # Snapshots for inspection
        self.snapshots: List[TreeSnapshot] = []
        self.current_snapshot: Optional[TreeSnapshot] = None

    # ========================================================================
    # PHASE 1: SELECTION
    # ========================================================================

    def select(self, node: MCTSNode) -> Tuple[MCTSNode, List[MCTSNode]]:
        """
        Selection: Navigate from root to leaf using UCB1.
        Returns (leaf_node, path_taken).
        """
        path = [node]
        current = node

        while not current.is_leaf and current.is_fully_expanded and not current.is_terminal:
            if not current.children:
                break

            # UCB1 selection: pick child with highest UCB1 score
            best_child = max(current.children, key=lambda c: c.ucb1(self.C))
            current = best_child
            path.append(current)
            current.selection_count += 1

        return current, path

    # ========================================================================
    # PHASE 2: EXPANSION
    # ========================================================================

    def expand(self, node: MCTSNode) -> Optional[MCTSNode]:
        """
        Expansion: Add one new child node from untried actions.
        Returns the new child, or None if fully expanded.
        """
        if node.is_fully_expanded or node.is_terminal:
            return None

        # Pick an untried action
        action = node.untried_actions.pop(random.randrange(len(node.untried_actions)))

        # Apply action to get child state
        child_state, _ = self.env.apply_action(node.state.copy(), action)

        # Get legal actions for child
        child_actions = self.env.get_legal_actions(child_state)

        child = MCTSNode(
            state=child_state,
            action=action,
            parent=node,
            untried_actions=child_actions,
        )

        node.children.append(child)
        node.is_leaf = False
        self.node_count += 1

        return child

    # ========================================================================
    # PHASE 3: SIMULATION (ROLLOUT)
    # ========================================================================

    def simulate(self, node: MCTSNode) -> float:
        """
        Simulation: Run stochastic rollout from this node.
        Uses the environment's weather simulator with current chaos factor.
        """
        return self.env.rollout(node.state.copy(), depth=self.rollout_depth)

    # ========================================================================
    # PHASE 4: BACKPROPAGATION
    # ========================================================================

    def backpropagate(self, path: List[MCTSNode], reward: float) -> None:
        """
        Backpropagation: Update statistics for all nodes in the selection path.
        The reward flows back like a pulse of light from leaf to root.
        """
        for node in reversed(path):
            node.visits += 1
            node.total_reward += reward

    # ========================================================================
    # TREE PRUNING (Memory Management)
    # ========================================================================

    def prune_tree(self, keep_depth: int = 3) -> int:
        """
        Prune nodes beyond 'keep_depth' to prevent memory explosion.
        Returns number of nodes removed.
        """
        if self.root is None:
            return 0

        removed = 0

        def _prune(node: MCTSNode, depth: int) -> None:
            nonlocal removed
            if depth >= keep_depth:
                # Remove grandchildren
                for child in node.children:
                    removed += len(child.children)
                    child.children = []
                    child.is_leaf = True
            else:
                for child in node.children:
                    _prune(child, depth + 1)

        _prune(self.root, 0)
        self.node_count -= removed
        return removed

    # ========================================================================
    # MAIN SEARCH LOOP
    # ========================================================================

    async def search(self, initial_state: GridState) -> Tuple[Action, Dict[str, Any]]:
        """
        Run the full MCTS search loop.
        Returns (best_action, metadata).
        """
        self.is_running = True
        self.iteration = 0

        # Initialize root
        root_actions = self.env.get_legal_actions(initial_state)
        self.root = MCTSNode(
            state=initial_state,
            action=None,
            parent=None,
            untried_actions=root_actions,
        )
        self.node_count = 1

        start_time = time.time()

        for i in range(self.max_iterations):
            if not self.is_running:
                break

            # Pause handling
            while self.is_paused:
                await asyncio.sleep(0.1)

            self.iteration = i + 1

            # --- PHASE 1: SELECTION ---
            leaf, path = self.select(self.root)
            selection_ids = [n.node_id for n in path]

            if self.on_selection:
                await self.on_selection({
                    "phase": "selection",
                    "iteration": self.iteration,
                    "path": [n.to_dict() for n in path],
                    "path_ids": selection_ids,
                })

            # --- PHASE 2: EXPANSION ---
            child = self.expand(leaf)

            if child:
                simulation_node = child
                if self.on_expansion:
                    await self.on_expansion({
                        "phase": "expansion",
                        "iteration": self.iteration,
                        "new_node": child.to_dict(),
                        "parent_id": leaf.node_id,
                    })
            else:
                simulation_node = leaf

            # --- PHASE 3: SIMULATION ---
            reward = self.simulate(simulation_node)

            if self.on_rollout:
                await self.on_rollout({
                    "phase": "rollout",
                    "iteration": self.iteration,
                    "node_id": simulation_node.node_id,
                    "reward": round(reward, 2),
                    "depth": self.rollout_depth,
                })

            # --- PHASE 4: BACKPROPAGATION ---
            self.backpropagate(path + ([child] if child else []), reward)

            if self.on_backprop:
                await self.on_backprop({
                    "phase": "backprop",
                    "iteration": self.iteration,
                    "path_ids": selection_ids + ([child.node_id] if child else []),
                    "reward": round(reward, 2),
                    "updated_nodes": [n.to_dict() for n in reversed(path + ([child] if child else []))],
                })

            # Iteration complete
            if self.on_iteration:
                await self.on_iteration({
                    "iteration": self.iteration,
                    "node_count": self.node_count,
                    "best_ucb": round(max((c.ucb1(self.C) for c in self.root.children), default=0), 3),
                })

            # Memory management: prune if too large
            if self.node_count > self.max_tree_nodes:
                removed = self.prune_tree(keep_depth=3)
                if self.on_iteration:
                    await self.on_iteration({
                        "event": "prune",
                        "removed_nodes": removed,
                        "node_count": self.node_count,
                    })

            # Small yield to prevent blocking
            if i % 10 == 0:
                await asyncio.sleep(0.001)

        elapsed = time.time() - start_time

        # Select best action: most visited child (robust choice)
        if not self.root.children:
            best_action = random.choice(self.env.get_legal_actions(initial_state))
            best_child = None
        else:
            best_child = max(self.root.children, key=lambda c: c.visits)
            best_action = best_child.action

        self.is_running = False

        metadata = {
            "iterations": self.iteration,
            "elapsed_seconds": round(elapsed, 3),
            "nodes_explored": self.node_count,
            "best_visits": best_child.visits if best_child else 0,
            "best_avg_reward": round(best_child.avg_reward, 3) if best_child else 0,
            "exploration_constant": self.C,
            "chaos_factor": self.env.chaos_factor,
        }

        if self.on_complete:
            await self.on_complete({
                "phase": "complete",
                "best_action": best_action.value if best_action else None,
                "metadata": metadata,
                "tree_summary": self._tree_summary(),
            })

        return best_action, metadata

    def _tree_summary(self) -> Dict[str, Any]:
        """Generate a summary of the tree for final transmission."""
        if not self.root:
            return {}

        def _count_nodes(node: MCTSNode) -> Tuple[int, int, float]:
            total = 1
            leaves = 1 if node.is_leaf else 0
            max_d = node.depth
            for child in node.children:
                t, l, d = _count_nodes(child)
                total += t
                leaves += l
                max_d = max(max_d, d)
            return total, leaves, max_d

        total, leaves, max_depth = _count_nodes(self.root)

        return {
            "total_nodes": total,
            "leaf_nodes": leaves,
            "max_depth": max_depth,
            "root_visits": self.root.visits,
            "root_children": len(self.root.children),
        }

    def get_tree_data(self) -> Dict[str, Any]:
        """Get full tree data for D3.js visualization."""
        if not self.root:
            return {}

        def _node_to_d3(node: MCTSNode) -> Dict[str, Any]:
            return {
                "id": node.node_id,
                "name": node.action.value if node.action else "ROOT",
                "visits": node.visits,
                "avg_reward": round(node.avg_reward, 3) if node.visits > 0 else 0,
                "ucb1": round(node.ucb1(self.C), 3) if node.visits > 0 else 999,
                "depth": node.depth,
                "children": [_node_to_d3(c) for c in node.children],
                "state": node.to_dict().get("state"),
            }

        return _node_to_d3(self.root)

    def pause(self):
        """Pause the search for snapshot inspection."""
        self.is_paused = True
        self._capture_snapshot()

    def resume(self):
        """Resume the search."""
        self.is_paused = False

    def stop(self):
        """Stop the search entirely."""
        self.is_running = False

    def _capture_snapshot(self):
        """Capture current tree state for inspection."""
        if self.root:
            best_child = max(self.root.children, key=lambda c: c.visits) if self.root.children else None
            snapshot = TreeSnapshot(
                iteration=self.iteration,
                timestamp=time.time(),
                root=self.root.to_dict(),
                selection_path=[],  # Would need to track current path
                rollout_result=0.0,
                best_action=best_child.action.value if best_child else None,
            )
            self.snapshots.append(snapshot)
            self.current_snapshot = snapshot
