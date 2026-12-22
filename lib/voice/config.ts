export interface GnaniConfig {
  apiKey: string;
  model: string;
  languageCode: string;
  format: string;
  sampleRate: number;
}

/**
 * Reads the Gnani settings from the server environment. The API key never
 * leaves the server: it is only used for the outbound provider connection.
 */
export function readGnaniConfig(): GnaniConfig | null {
  const apiKey = process.env.GNANI_API_KEY?.trim();
  if (!apiKey) return null;

  return {
    apiKey,
    model: process.env.GNANI_MODEL?.trim() || "prisma-v3.0",
    languageCode: process.env.GNANI_LANGUAGE_CODE?.trim() || "indic-auto",
    format: process.env.GNANI_FORMAT?.trim() || "transcribe",
    sampleRate: 16000,
  };
}
