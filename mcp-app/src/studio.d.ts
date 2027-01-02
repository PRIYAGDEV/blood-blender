export interface FrameBounds {
  min: number;
  max: number;
}

export interface RpcErrorData {
  code: string;
  message: string;
}

export interface InspectWarning {
  severity: "warning" | "error";
  kind: string;
  message: string;
  node: string | null;
  related: string | null;
}

export interface SelectionProjection {
  visible: boolean;
  x: number;
  y: number;
}

export function timelineBounds(tracks: unknown): FrameBounds;
export function clampFrame(value: unknown, min: number, max: number): number;
export function rpcError(envelope: unknown, fallback?: string): RpcErrorData | null;
export function inspectWarnings(scene: unknown): InspectWarning[];
export function parseVec3Text(text: unknown): [number, number, number] | null;
export function projectSelection(scene: unknown, selectedName: string | null, view?: string): SelectionProjection;
