export const LIMITS = {
  wsMaxPayload: 16 * 1024,
  wsRatePerSec: 20,
  wsBurst: 40,
  httpJsonMax: 16 * 1024,
  sandboxCallMs: 2000,
  sandboxMemoryMb: 128,
  adminFailuresPerMin: 5,
} as const;
