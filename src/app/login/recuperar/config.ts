export const RECOVERY_SESSION = "supabase-recovery-session";
export const recoveryOrigin = process.env.NODE_ENV === "development"
  ? "http://localhost:3000"
  : "https://agente-ia-nuevo.vercel.app";
