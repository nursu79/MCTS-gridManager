// types/index.ts — Type definitions for the MCTS Grid Manager

export interface GridState {
  battery_level: number;
  solar_output: number;
  wind_output: number;
  grid_price: number;
  city_demand: number;
  hour_of_day: number;
  day: number;
  total_profit: number;
  blackouts: number;
}

export interface MCTSNode {
  id: number;
  action: string;
  visits: number;
  avg_reward: number | string;
  total_reward: number;
  state: GridState;
  children_count: number;
  untried: string[];
  children?: MCTSNode[];
}

export interface IterationLog {
  iteration: number;
  phase: string;
  selection_path: number[];
  expanded_node: number;
  rollout_reward: number;
  root_best_child: string | null;
  tree_size: number;
  ucb_values: UCBValue[];
  timestamp?: number;
  chaos_factor?: number;
}

export interface UCBValue {
  node_id: number;
  action: string;
  ucb: number;
  visits: number;
}

export interface SimulationConfig {
  iterations: number;
  chaos_factor: number;
  season: string;
  battery_level: number;
  hour_of_day: number;
}

export interface WSMessage {
  type: 'iteration' | 'complete' | 'started' | 'paused' | 'resumed' | 'stopped' | 'error' | 'snapshot';
  data?: IterationLog;
  best_action?: string;
  root_visits?: number;
  tree_size?: number;
  tree_snapshot?: MCTSNode;
  iteration_count?: number;
  final_state?: GridState;
  snapshot?: MCTSNode;
  message?: string;
}

export interface WeatherData {
  hour: number;
  weather: {
    solar_irradiance: number;
    wind_speed: number;
    temperature: number;
    cloud_cover: number;
    pattern: string;
  };
  demand: number;
  estimated_price: number;
}

export interface GridMetrics {
  batteryPercent: number;
  solarInput: number;
  windInput: number;
  currentProfit: number;
  currentPrice: number;
  demand: number;
  renewablePercent: number;
  blackouts: number;
}
