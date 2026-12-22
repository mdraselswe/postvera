import { designSchema, type DesignConfig } from "./schema.ts";

/**
 * Calm Violet, locked 22 Dec 2026: warm canvas, deep-ink sidebar, violet
 * primary action, soft elevation, hairline borders and restrained motion.
 * Exact colour tokens live in src/app/globals.css.
 */
const design: DesignConfig = {
  radius: "0.75rem",
  controlShape: "rounded",
  border: "hairline",
  elevation: "soft",
  density: "comfortable",
  motion: "crisp",
  texture: "none",
  neutral: { hue: 282, chroma: 0.018 },
};

export const designConfig = designSchema.parse(design);
