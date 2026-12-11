// Etapas del embudo (enum contact_stage). Módulo compartido servidor/cliente.
export type Stage = "new" | "engaged" | "qualified" | "customer" | "lost";

export const STAGES: Stage[] = ["new", "engaged", "qualified", "customer", "lost"];

export const STAGE_LABEL: Record<Stage, string> = {
  new: "Nuevo",
  engaged: "En conversación",
  qualified: "Calificado",
  customer: "Cliente",
  lost: "Perdido",
};
