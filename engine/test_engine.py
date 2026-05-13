import pytest
import asyncio
from engine.grid_env import GridEnvironment, Action, GridState
from engine.mcts_core import MCTSEngine, MCTSNode

def test_grid_environment_transitions():
    env = GridEnvironment(chaos_factor=0.0)  # Deterministic for testing
    state = env.get_initial_state()
    
    # Test POWER_CITY action
    new_state, reward = env.apply_action(state, Action.POWER_CITY)
    assert new_state.hour_of_day == 1
    assert isinstance(reward, float)

def test_terminal_state_horizon():
    env = GridEnvironment()
    # Create a state at the horizon
    state = env.get_initial_state()
    state.hour_of_day = 24
    
    node = MCTSNode(state=state)
    assert node.is_terminal == True

@pytest.mark.asyncio
async def test_mcts_search_basic():
    env = GridEnvironment(chaos_factor=0.0)
    state = env.get_initial_state()
    engine = MCTSEngine(env=env, max_iterations=10)
    
    best_action, metadata = await engine.search(state)
    assert isinstance(best_action, Action)
    assert metadata["iterations"] == 10
    assert metadata["nodes_explored"] > 0
