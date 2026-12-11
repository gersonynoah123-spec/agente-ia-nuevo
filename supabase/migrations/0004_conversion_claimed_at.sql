-- ============================================================================
-- 0004 · Hora del reclamo de envío de una conversión a Meta.
-- Un envío "en curso" se mide desde que se reclamó, no desde que se registró
-- la conversión: así dos reintentos seguidos nunca envían dos veces.
-- Solo agrega una columna; no modifica datos existentes.
-- ============================================================================
ALTER TABLE public.conversion_events ADD COLUMN claimed_at TIMESTAMPTZ;
