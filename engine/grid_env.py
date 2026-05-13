"""
grid_env.py — Stochastic Smart Grid Environment
------------------------------------------------
Simulates a sustainable city power grid with stochastic renewable energy
(solar, wind), variable demand, dynamic grid pricing, and battery storage.

State Space S: [Battery_Level, Solar_Output, Wind_Output, Grid_Price, City_Demand, Hour_of_Day]
Action Space A: {POWER_CITY, STORE_ENERGY, SELL_TO_GRID, BUY_FROM_GRID}
"""

import random
import math
from dataclasses import dataclass, field
from typing import List, Tuple, Optional
from enum import Enum
import numpy as np

class Action(Enum):
    POWER_CITY = "power_city"       # Use battery/renewables to meet demand
    STORE_ENERGY = "store_energy"   # Excess renewable → battery
    SELL_TO_GRID = "sell_to_grid"   # Sell excess if prices high
    BUY_FROM_GRID = "buy_from_grid" # Charge battery from grid if prices low

@dataclass
class GridState:
    """Represents the state of the smart grid at a given timestep."""
    battery_level: float          # kWh (0 to max_battery)
    solar_output: float           # kW current generation
    wind_output: float            # kW current generation
    grid_price: float             # $/kWh (dynamic)
    city_demand: float            # kW current demand
    hour_of_day: int              # 0-23
    day_of_year: int = 0          # 0-364
    profit: float = 0.0           # Cumulative profit/loss
    blackouts: int = 0            # Number of blackouts occurred

    def to_tuple(self) -> Tuple:
        return (self.battery_level, self.solar_output, self.wind_output,
                self.grid_price, self.city_demand, self.hour_of_day)

    def copy(self) -> 'GridState':
        return GridState(
            battery_level=self.battery_level,
            solar_output=self.solar_output,
            wind_output=self.wind_output,
            grid_price=self.grid_price,
            city_demand=self.city_demand,
            hour_of_day=self.hour_of_day,
            day_of_year=self.day_of_year,
            profit=self.profit,
            blackouts=self.blackouts
        )

class StochasticWeatherSimulator:
    """
    Simulates weather patterns using random walk with seasonal baselines.
    Higher chaos_factor = more variance in predictions (forces MCTS to explore deeper).
    """

    def __init__(self, chaos_factor: float = 1.0, seed: Optional[int] = None):
        self.chaos_factor = max(0.1, chaos_factor)
        if seed is not None:
            random.seed(seed)
            np.random.seed(seed)

    def _seasonal_solar_baseline(self, hour: int, day: int) -> float:
        """Solar follows a bell curve during daylight hours, seasonal variation."""
        if hour < 6 or hour > 19:
            return 0.0
        # Peak at noon (hour 12-13), seasonal modifier
        seasonal = 1.0 + 0.3 * math.sin(2 * math.pi * day / 365 - math.pi/2)
        hourly = math.sin(math.pi * (hour - 6) / 13)  # 6am to 7pm
        return max(0, 80 * seasonal * hourly)  # Max 80 kW

    def _seasonal_wind_baseline(self, hour: int, day: int) -> float:
        """Wind is more erratic, higher at night and winter."""
        seasonal = 1.0 + 0.4 * math.sin(2 * math.pi * day / 365 + math.pi)
        nocturnal = 1.0 + 0.3 * (1 if hour < 6 or hour > 20 else 0)
        return 40 * seasonal * nocturnal  # Base 40 kW

    def _demand_baseline(self, hour: int, day: int) -> float:
        """Demand peaks morning (7-9) and evening (18-22)."""
        morning_peak = 50 * math.exp(-((hour - 8) ** 2) / 4)
        evening_peak = 70 * math.exp(-((hour - 20) ** 2) / 8)
        base = 30  # Base load
        seasonal = 1.0 + 0.2 * math.sin(2 * math.pi * day / 365)
        return (base + morning_peak + evening_peak) * seasonal

    def _grid_price_baseline(self, hour: int, day: int) -> float:
        """Grid price follows demand (peak pricing)."""
        base_price = 0.12  # $/kWh
        peak_multiplier = 1.0 + 0.5 * math.exp(-((hour - 20) ** 2) / 8)
        return base_price * peak_multiplier

    def step(self, state: GridState) -> GridState:
        """
        Advance one hour with stochastic weather/demand evolution.
        Uses random walk: next_value = baseline + noise + momentum from previous.
        """
        h = state.hour_of_day
        d = state.day_of_year

        # Solar: random walk around seasonal baseline
        solar_base = self._seasonal_solar_baseline(h, d)
        solar_noise = np.random.normal(0, 15 * self.chaos_factor)
        solar = max(0, solar_base + solar_noise)

        # Wind: more chaotic
        wind_base = self._seasonal_wind_baseline(h, d)
        wind_noise = np.random.normal(0, 20 * self.chaos_factor)
        wind = max(0, wind_base + wind_noise)

        # Demand
        demand_base = self._demand_baseline(h, d)
        demand_noise = np.random.normal(0, 10 * self.chaos_factor)
        demand = max(10, demand_base + demand_noise)

        # Grid price
        price_base = self._grid_price_baseline(h, d)
        price_noise = np.random.normal(0, 0.03 * self.chaos_factor)
        price = max(0.05, price_base + price_noise)

        next_hour = (h + 1) % 24
        next_day = d + (1 if next_hour == 0 else 0)

        return GridState(
            battery_level=state.battery_level,
            solar_output=round(solar, 2),
            wind_output=round(wind, 2),
            grid_price=round(price, 4),
            city_demand=round(demand, 2),
            hour_of_day=next_hour,
            day_of_year=next_day,
            profit=state.profit,
            blackouts=state.blackouts
        )


class GridEnvironment:
    """
    The smart grid environment. Handles state transitions, reward computation,
    and action validity.
    """

    MAX_BATTERY = 500.0       # kWh capacity
    BATTERY_EFFICIENCY = 0.95 # Round-trip efficiency
    TRANSFER_RATE = 100.0     # Max kW transfer rate per action
    BLACKOUT_PENALTY = -1000.0

    def __init__(self, chaos_factor: float = 1.0):
        self.weather = StochasticWeatherSimulator(chaos_factor=chaos_factor)
        self.chaos_factor = chaos_factor

    def get_initial_state(self) -> GridState:
        """Generate a realistic starting state."""
        return GridState(
            battery_level=250.0,
            solar_output=0.0,
            wind_output=30.0,
            grid_price=0.12,
            city_demand=35.0,
            hour_of_day=0,
            day_of_year=0,
            profit=0.0,
            blackouts=0
        )

    def get_legal_actions(self, state: GridState) -> List[Action]:
        """Return valid actions for the current state."""
        actions = []
        total_renewable = state.solar_output + state.wind_output

        # Can always try to power the city
        actions.append(Action.POWER_CITY)

        # Store energy if excess renewables exist and battery not full
        if total_renewable > state.city_demand and state.battery_level < self.MAX_BATTERY:
            actions.append(Action.STORE_ENERGY)

        # Sell to grid if excess and price is decent
        if total_renewable > state.city_demand and state.grid_price > 0.10:
            actions.append(Action.SELL_TO_GRID)

        # Buy from grid if price is low and battery not full
        if state.grid_price < 0.10 and state.battery_level < self.MAX_BATTERY:
            actions.append(Action.BUY_FROM_GRID)

        return actions if actions else [Action.POWER_CITY]

    def apply_action(self, state: GridState, action: Action) -> Tuple[GridState, float]:
        """
        Apply an action and return (new_state, reward).

        Reward Structure:
        - Blackout (cannot meet demand): 0 (terminal failure)
        - Success: Profit-based reward + stability bonus
        """
        new_state = state.copy()
        total_renewable = state.solar_output + state.wind_output
        reward = 0.0

        if action == Action.POWER_CITY:
            # Use renewables first, then battery, then grid
            deficit = state.city_demand - total_renewable

            if deficit <= 0:
                # Excess renewable — waste it (or could auto-store)
                new_state.battery_level = min(
                    self.MAX_BATTERY,
                    state.battery_level + abs(deficit) * self.BATTERY_EFFICIENCY
                )
                reward = 10.0  # Stability bonus
            else:
                # Need battery
                battery_draw = min(deficit, state.battery_level)
                new_state.battery_level = state.battery_level - battery_draw
                remaining_deficit = deficit - battery_draw

                if remaining_deficit > 0:
                    # Need grid — costs money
                    grid_cost = remaining_deficit * state.grid_price
                    new_state.profit = state.profit - grid_cost
                    reward = -grid_cost * 0.1  # Small penalty for grid dependency
                else:
                    reward = 5.0  # Used battery, good

        elif action == Action.STORE_ENERGY:
            excess = total_renewable - state.city_demand
            if excess > 0:
                stored = min(excess, self.TRANSFER_RATE,
                           self.MAX_BATTERY - state.battery_level)
                new_state.battery_level = state.battery_level + stored * self.BATTERY_EFFICIENCY
                reward = stored * 0.05  # Small reward for storage
            else:
                # No excess — must buy from grid to store (bad idea)
                reward = -5.0

        elif action == Action.SELL_TO_GRID:
            excess = total_renewable - state.city_demand
            if excess > 0:
                sold = min(excess, self.TRANSFER_RATE)
                revenue = sold * state.grid_price
                new_state.profit = state.profit + revenue

                # Still need to power city
                deficit = state.city_demand - (total_renewable - sold)
                if deficit > 0:
                    battery_draw = min(deficit, state.battery_level)
                    new_state.battery_level = state.battery_level - battery_draw
                    remaining = deficit - battery_draw
                    if remaining > 0:
                        # BLACKOUT — cannot meet demand
                        new_state.blackouts = state.blackouts + 1
                        return new_state, 0.0  # Terminal failure

                reward = revenue * 10  # Profit reward
            else:
                reward = -10.0

        elif action == Action.BUY_FROM_GRID:
            if state.grid_price < 0.10:
                bought = min(self.TRANSFER_RATE,
                           self.MAX_BATTERY - state.battery_level)
                cost = bought * state.grid_price
                new_state.battery_level = state.battery_level + bought * self.BATTERY_EFFICIENCY
                new_state.profit = state.profit - cost

                # Still need to power city from renewables
                deficit = state.city_demand - total_renewable
                if deficit > 0:
                    battery_draw = min(deficit, new_state.battery_level)
                    new_state.battery_level -= battery_draw
                    remaining = deficit - battery_draw
                    if remaining > 0:
                        new_state.blackouts = state.blackouts + 1
                        return new_state, 0.0

                reward = bought * 0.02  # Small reward for cheap storage
            else:
                reward = -5.0

        # Check for blackout (demand not met)
        # This is a simplified check — real logic is in action-specific handling above

        # Stability score component
        battery_ratio = new_state.battery_level / self.MAX_BATTERY
        stability_bonus = battery_ratio * 2.0

        # Operational cost ($0.50 per hour) to keep profit dynamic
        new_state.profit -= 0.50

        total_reward = reward + stability_bonus

        # Advance weather
        new_state = self.weather.step(new_state)

        return new_state, total_reward

    def is_terminal(self, state: GridState, horizon: int = 24) -> bool:
        """Terminal if blackout occurred or horizon reached."""
        return state.blackouts > 0 or state.hour_of_day >= horizon

    def rollout(self, state: GridState, depth: int = 24) -> float:
        """
        Stochastic rollout: simulate random actions for 'depth' hours.
        Returns cumulative reward (0 if blackout occurs).
        """
        current = state.copy()
        total_reward = 0.0

        for _ in range(depth):
            if self.is_terminal(current):
                break

            actions = self.get_legal_actions(current)
            action = random.choice(actions)
            current, reward = self.apply_action(current, action)
            total_reward += reward

            if current.blackouts > 0:
                return 0.0  # Blackout = zero reward

        # Final score: profit + stability
        stability_score = (current.battery_level / self.MAX_BATTERY) * 50
        profit_score = current.profit * 100

        return max(0, total_reward + stability_score + profit_score)
