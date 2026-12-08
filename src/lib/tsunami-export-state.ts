// Browser-safe hand-off of the tsunami panel's computed outputs to the place exports.
// The panel writes the exact engine results it shows; exports read them, never recompute or guess.
import type { MatlabTsunamiInput } from "./matlab-export";
import type { ScreeningPoint } from "./tsunami-physics";
import type { ScenarioResult } from "./tsunami-scenario";

export interface TsunamiPanelState {
  placeId: string;
  /** Inside Slab2 + ETOPO 2022 regional coverage (null while sidecars load). */
  covered: boolean | null;
  hRefM: number;
  scenario: {
    mode: "hindcast" | "what-if";
    result: ScenarioResult;
    benchmarkId: number | null;
  } | null;
  curve: ScreeningPoint[] | null;
  matlab: MatlabTsunamiInput | null;
}
const states = new Map<string, TsunamiPanelState>();
export function setTsunamiPanelState(state: TsunamiPanelState): void {
  states.set(state.placeId, state);
}
export function getTsunamiPanelState(placeId: string): TsunamiPanelState | null {
  return states.get(placeId) ?? null;
}
export function clearTsunamiPanelState(placeId: string): void {
  states.delete(placeId);
}
