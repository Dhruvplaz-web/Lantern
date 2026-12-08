/** Decoded night-map files and the joined graph for the current trip (used by the routing thread). */
import { decodeCityGraph, CityGraph } from './format';
import { mergeGraphs } from './merge';

export class GraphStore {
  private graphs = new Map<string, CityGraph>();
  private merged: { key: string; graph: CityGraph } | null = null;

  has(key: string) {
    return this.graphs.has(key);
  }

  add(key: string, buffer: ArrayBuffer) {
    this.graphs.set(key, decodeCityGraph(buffer));
    // Keep memory bounded on phones: at most 16 decoded files.
    if (this.graphs.size > 16) {
      const first = this.graphs.keys().next().value as string;
      this.graphs.delete(first);
    }
  }

  graphFor(keys: string[]): CityGraph {
    const sorted = [...keys].sort();
    const mk = sorted.join('|');
    if (this.merged?.key === mk) return this.merged.graph;
    const parts = sorted.map(k => {
      const g = this.graphs.get(k);
      if (!g) throw new Error(`Map file ${k} is not loaded.`);
      return g;
    });
    const graph = mergeGraphs(parts);
    this.merged = { key: mk, graph };
    return graph;
  }
}

