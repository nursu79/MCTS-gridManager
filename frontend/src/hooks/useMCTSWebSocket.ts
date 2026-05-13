// hooks/useMCTSWebSocket.ts — WebSocket hook for MCTS streaming

import { useState, useCallback, useRef, useEffect } from 'react';
import { WSMessage, IterationLog, SimulationConfig, MCTSNode } from '../types';

const WS_URL = 'ws://localhost:8000/ws/mcts';

export function useMCTSWebSocket() {
  const [isConnected, setIsConnected] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [iterations, setIterations] = useState<IterationLog[]>([]);
  const [latestIteration, setLatestIteration] = useState<IterationLog | null>(null);
  const [treeSnapshot, setTreeSnapshot] = useState<MCTSNode | null>(null);
  const [bestAction, setBestAction] = useState<string | null>(null);
  const [finalState, setFinalState] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const iterationBuffer = useRef<IterationLog[]>([]);

  // Batch update iterations for performance
  useEffect(() => {
    const interval = setInterval(() => {
      if (iterationBuffer.current.length > 0) {
        setIterations(prev => {
          const combined = [...prev, ...iterationBuffer.current];
          iterationBuffer.current = [];
          // Keep last 1000 for memory management
          return combined.slice(-1000);
        });
      }
    }, 100);
    return () => clearInterval(interval);
  }, []);

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);

    ws.onopen = () => {
      setIsConnected(true);
      setError(null);
    };

    ws.onmessage = (event) => {
      const msg: WSMessage = JSON.parse(event.data);

      switch (msg.type) {
        case 'iteration':
          if (msg.data) {
            iterationBuffer.current.push(msg.data);
            setLatestIteration(msg.data);
          }
          break;

        case 'complete':
          setIsRunning(false);
          setBestAction(msg.best_action || null);
          setFinalState(msg.final_state || null);
          if (msg.tree_snapshot) {
            setTreeSnapshot(msg.tree_snapshot);
          }
          break;

        case 'started':
          setIsRunning(true);
          setIsPaused(false);
          setIterations([]);
          iterationBuffer.current = [];
          break;

        case 'paused':
          setIsPaused(true);
          break;

        case 'resumed':
          setIsPaused(false);
          break;

        case 'stopped':
          setIsRunning(false);
          setIsPaused(false);
          break;

        case 'error':
          setError(msg.message || 'Unknown error');
          setIsRunning(false);
          break;

        case 'snapshot':
          if (msg.snapshot) {
            setTreeSnapshot(msg.snapshot);
          }
          break;
      }
    };

    ws.onclose = () => {
      setIsConnected(false);
      setIsRunning(false);
    };

    ws.onerror = () => {
      setError('WebSocket connection failed');
      setIsConnected(false);
    };

    wsRef.current = ws;
  }, []);

  const disconnect = useCallback(() => {
    wsRef.current?.close();
    wsRef.current = null;
    setIsConnected(false);
  }, []);

  const startSearch = useCallback((config: SimulationConfig) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Not connected to server');
      return;
    }

    wsRef.current.send(JSON.stringify({
      action: 'start',
      config: {
        iterations: config.iterations,
        chaos_factor: config.chaos_factor,
        season: config.season,
      },
      battery_level: config.battery_level,
      hour_of_day: config.hour_of_day,
    }));
  }, []);

  const pauseSearch = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ action: 'pause' }));
  }, []);

  const resumeSearch = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ action: 'resume' }));
  }, []);

  const stopSearch = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ action: 'stop' }));
  }, []);

  const getSnapshot = useCallback((maxDepth: number = 4) => {
    wsRef.current?.send(JSON.stringify({
      action: 'get_snapshot',
      max_depth: maxDepth,
    }));
  }, []);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    isConnected,
    isRunning,
    isPaused,
    iterations,
    latestIteration,
    treeSnapshot,
    bestAction,
    finalState,
    error,
    connect,
    disconnect,
    startSearch,
    pauseSearch,
    resumeSearch,
    stopSearch,
    getSnapshot,
  };
}
