import type { ProjectDoc } from "./model";

export type Selection = { type: "slot" | "bone"; id: string } | null;
export type Mode = "rig" | "pose";
export type Tool = "geser" | "putar" | "pivot" | "ik" | "mesh";
export type UpdateDoc = (mutate: (draft: ProjectDoc) => void, record?: boolean) => void;
