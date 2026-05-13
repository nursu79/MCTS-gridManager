"""
main.py — FastAPI Backend with WebSocket Streaming
---------------------------------------------------
Exposes:
  - REST API for grid state, actions, and configuration
  - WebSocket endpoint for real-time MCTS visualization
  - MCTS search execution with live tree streaming

Endpoints:
  GET  /               → Health check
  GET  /state          → Current grid state
  POST /search         → Start MCTS search (returns via WS)
  POST /config         → Update chaos factor, iterations, etc.
  WS   /ws/mcts        → Real-time MCTS tree streaming
"""

import asyncio
import json
import time
from typing import Dict, List, Optional, Any
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from engine.grid_env import GridEnvironment, GridState, Action
from engine.mcts_core import MCTSEngine, MCTSNode


# ============================================================================
# CONFIGURATION MODELS
# ============================================================================

class SearchConfig(BaseModel):
    chaos_factor: float = 1.0
    iterations: int = 500
    exploration_constant: float = 1.41
    rollout_depth: int = 24
    max_tree_nodes: int = 5000

class ActionRequest(BaseModel):
    action: str  # "power_city", "store_energy", "sell_to_grid", "buy_from_grid"


# ============================================================================
# GLOBAL STATE
# ============================================================================

class GridManager:
    """Singleton managing the grid environment and MCTS engine."""

    def __init__(self):
        self.env = GridEnvironment(chaos_factor=1.0)
        self.current_state = self.env.get_initial_state()
        self.engine: Optional[MCTSEngine] = None
        self.search_history: List[Dict] = []
        self.config = SearchConfig()
        self.is_searching = False

        # WebSocket connections
        self.connections: List[WebSocket] = []

    def reset(self):
        self.current_state = self.env.get_initial_state()
        self.search_history = []
        self.engine = None

    async def broadcast(self, message: Dict[str, Any]):
        """Send message to all connected WebSocket clients."""
        dead = []
        for ws in self.connections:
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            if ws in self.connections:
                self.connections.remove(ws)


manager = GridManager()


# ============================================================================
# FASTAPI APP
# ============================================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup/shutdown events."""
    print("🌱 Grid Manager starting up...")
    yield
    print("🛑 Grid Manager shutting down...")

app = FastAPI(
    title="MCTS Strategic Grid Manager",
    description="Monte Carlo Tree Search for Sustainable Energy Distribution",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================================
# REST ENDPOINTS
# ============================================================================

@app.get("/")
async def health():
    return {
        "status": "online",
        "service": "MCTS Strategic Grid Manager",
        "version": "1.0.0",
    }

@app.get("/state")
async def get_state():
    """Get current grid state."""
    return {
        "state": {
            "battery_level": round(manager.current_state.battery_level, 1),
            "battery_percent": round(manager.current_state.battery_level / GridEnvironment.MAX_BATTERY * 100, 1),
            "solar_output": round(manager.current_state.solar_output, 1),
            "wind_output": round(manager.current_state.wind_output, 1),
            "grid_price": round(manager.current_state.grid_price, 4),
            "city_demand": round(manager.current_state.city_demand, 1),
            "hour_of_day": manager.current_state.hour_of_day,
            "day_of_year": manager.current_state.day_of_year,
            "profit": round(manager.current_state.profit, 2),
            "blackouts": manager.current_state.blackouts,
        },
        "legal_actions": [a.value for a in manager.env.get_legal_actions(manager.current_state)],
        "is_searching": manager.is_searching,
    }

@app.post("/config")
async def update_config(config: SearchConfig):
    """Update simulation configuration."""
    manager.config = config
    manager.env = GridEnvironment(chaos_factor=config.chaos_factor)
    return {"status": "updated", "config": config.dict()}

@app.get("/config")
async def get_config():
    return manager.config.dict()

@app.post("/action")
async def apply_action(request: ActionRequest):
    """Apply a manual action to the grid."""
    try:
        action = Action(request.action)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid action: {request.action}")

    legal = manager.env.get_legal_actions(manager.current_state)
    if action not in legal:
        raise HTTPException(status_code=400, detail=f"Action {request.action} not legal in current state")

    new_state, reward = manager.env.apply_action(manager.current_state.copy(), action)
    manager.current_state = new_state

    return {
        "action": action.value,
        "reward": round(reward, 3),
        "new_state": {
            "battery_level": round(new_state.battery_level, 1),
            "solar_output": round(new_state.solar_output, 1),
            "wind_output": round(new_state.wind_output, 1),
            "grid_price": round(new_state.grid_price, 4),
            "city_demand": round(new_state.city_demand, 1),
            "hour_of_day": new_state.hour_of_day,
            "profit": round(new_state.profit, 2),
            "blackouts": new_state.blackouts,
        },
    }

@app.post("/reset")
async def reset_grid():
    """Reset grid to initial state."""
    manager.reset()
    return {"status": "reset", "state": await get_state()}


# ============================================================================
# WEBSOCKET ENDPOINT — THE LIVING BRAIN
# ============================================================================

@app.websocket("/ws/mcts")
async def mcts_websocket(websocket: WebSocket):
    """
    WebSocket for real-time MCTS visualization.

    Messages FROM client:
      {"type": "start_search"}     → Begin MCTS search
      {"type": "pause"}            → Pause search
      {"type": "resume"}           → Resume search
      {"type": "stop"}             → Stop search
      {"type": "get_tree"}         → Request full tree data
      {"type": "chaos", "value": x} → Update chaos factor

    Messages TO client:
      {"type": "selection", ...}   → Selection path
      {"type": "expansion", ...}   → New node created
      {"type": "rollout", ...}     → Rollout result
      {"type": "backprop", ...}    → Backpropagation pulse
      {"type": "iteration", ...}   → Iteration summary
      {"type": "complete", ...}    → Search complete
      {"type": "tree_data", ...}   → Full tree for D3
    """
    await websocket.accept()
    manager.connections.append(websocket)

    try:
        await websocket.send_json({
            "type": "connected",
            "message": "MCTS WebSocket connected. Send 'start_search' to begin.",
        })

        while True:
            data = await websocket.receive_json()
            msg_type = data.get("type", "")

            if msg_type == "start_search":
                if manager.is_searching:
                    await websocket.send_json({
                        "type": "error",
                        "message": "Search already in progress",
                    })
                    continue

                await _run_search(websocket)

            elif msg_type == "pause":
                if manager.engine:
                    manager.engine.pause()
                    await websocket.send_json({"type": "paused", "iteration": manager.engine.iteration})

            elif msg_type == "resume":
                if manager.engine:
                    manager.engine.resume()
                    await websocket.send_json({"type": "resumed"})

            elif msg_type == "stop":
                if manager.engine:
                    manager.engine.stop()
                    await websocket.send_json({"type": "stopped"})

            elif msg_type == "get_tree":
                if manager.engine and manager.engine.root:
                    tree_data = manager.engine.get_tree_data()
                    await websocket.send_json({
                        "type": "tree_data",
                        "tree": tree_data,
                        "iteration": manager.engine.iteration,
                    })

            elif msg_type == "chaos":
                value = float(data.get("value", 1.0))
                manager.config.chaos_factor = value
                manager.env = GridEnvironment(chaos_factor=value)
                await websocket.send_json({
                    "type": "config_updated",
                    "chaos_factor": value,
                })

            elif msg_type == "action":
                action_str = data.get("action", "")
                try:
                    action = Action(action_str)
                    legal = manager.env.get_legal_actions(manager.current_state)
                    if action in legal:
                        new_state, reward = manager.env.apply_action(manager.current_state.copy(), action)
                        manager.current_state = new_state
                        await websocket.send_json({
                            "type": "state_update",
                            "action": action_str,
                            "reward": round(reward, 3),
                            "state": {
                                "battery_level": round(new_state.battery_level, 1),
                                "battery_percent": round(new_state.battery_level / GridEnvironment.MAX_BATTERY * 100, 1),
                                "solar_output": round(new_state.solar_output, 1),
                                "wind_output": round(new_state.wind_output, 1),
                                "grid_price": round(new_state.grid_price, 4),
                                "city_demand": round(new_state.city_demand, 1),
                                "hour_of_day": new_state.hour_of_day,
                                "profit": round(new_state.profit, 2),
                                "blackouts": new_state.blackouts,
                            },
                        })
                    else:
                        await websocket.send_json({"type": "error", "message": f"Illegal action: {action_str}"})
                except ValueError:
                    await websocket.send_json({"type": "error", "message": f"Invalid action: {action_str}"})

            else:
                await websocket.send_json({
                    "type": "error",
                    "message": f"Unknown message type: {msg_type}",
                })

    except WebSocketDisconnect:
        if websocket in manager.connections:
            manager.connections.remove(websocket)
        print("Client disconnected")
    except Exception as e:
        print(f"WebSocket error: {e}")
        if websocket in manager.connections:
            manager.connections.remove(websocket)


async def _run_search(websocket: WebSocket):
    """Execute MCTS search with full WebSocket streaming."""
    manager.is_searching = True

    # Create engine with current config
    engine = MCTSEngine(
        env=manager.env,
        exploration_constant=manager.config.exploration_constant,
        max_iterations=manager.config.iterations,
        rollout_depth=manager.config.rollout_depth,
        max_tree_nodes=manager.config.max_tree_nodes,
    )
    manager.engine = engine

    # Set up streaming callbacks
    async def on_selection(data):
        data["type"] = "selection"
        await websocket.send_json(data)

    async def on_expansion(data):
        data["type"] = "expansion"
        await websocket.send_json(data)

    async def on_rollout(data):
        data["type"] = "rollout"
        await websocket.send_json(data)

    async def on_backprop(data):
        data["type"] = "backprop"
        await websocket.send_json(data)

    async def on_iteration(data):
        data["type"] = "iteration"
        await websocket.send_json(data)

    async def on_complete(data):
        data["type"] = "complete"
        await websocket.send_json(data)

    engine.on_selection = on_selection
    engine.on_expansion = on_expansion
    engine.on_rollout = on_rollout
    engine.on_backprop = on_backprop
    engine.on_iteration = on_iteration
    engine.on_complete = on_complete

    try:
        best_action, metadata = await engine.search(manager.current_state.copy())

        # Apply the best action to the real grid
        new_state, reward = manager.env.apply_action(manager.current_state.copy(), best_action)
        manager.current_state = new_state

        manager.search_history.append({
            "action": best_action.value,
            "metadata": metadata,
            "state_after": new_state.to_tuple(),
        })

        await websocket.send_json({
            "type": "decision",
            "best_action": best_action.value,
            "metadata": metadata,
            "reward": round(reward, 3),
            "new_state": {
                "battery_level": round(new_state.battery_level, 1),
                "battery_percent": round(new_state.battery_level / GridEnvironment.MAX_BATTERY * 100, 1),
                "solar_output": round(new_state.solar_output, 1),
                "wind_output": round(new_state.wind_output, 1),
                "grid_price": round(new_state.grid_price, 4),
                "city_demand": round(new_state.city_demand, 1),
                "hour_of_day": new_state.hour_of_day,
                "profit": round(new_state.profit, 2),
                "blackouts": new_state.blackouts,
            },
        })

    except Exception as e:
        await websocket.send_json({
            "type": "error",
            "message": f"Search failed: {str(e)}",
        })

    finally:
        manager.is_searching = False


# ============================================================================
# RUN
# ============================================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
