"use client";

import { useEffect, useState } from "react";

/**
 * Chart colors from the theme tokens. SVG attributes cannot read CSS variables,
 * so the values are read once on the page (and again if the theme changes).
 */
export function useChartColors() {
  const read = () => {
    const css = typeof window === "undefined" ? null : getComputedStyle(document.documentElement);
    const v = (name: string) => css?.getPropertyValue(name).trim() || "currentColor";
    return {
      primary: v("--kaspilo-primary"),
      accent: v("--kaspilo-accent"),
      muted: v("--kaspilo-text-muted"),
      border: v("--kaspilo-border"),
      surfaceMuted: v("--kaspilo-surface-muted"),
    };
  };
  const [colors, setColors] = useState(read);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setColors(read());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme"] });
    media.addEventListener("change", update);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
    };
  }, []);
  return colors;
}

export type ChartColors = ReturnType<typeof useChartColors>;

export const axis = (c: ChartColors) => ({ fontSize: 11, fill: c.muted });
export const tooltip = {
  contentStyle: {
    background: "var(--kaspilo-surface)",
    border: "1px solid var(--kaspilo-border)",
    borderRadius: 10,
    fontSize: 12,
    color: "var(--kaspilo-text)",
  },
  labelStyle: { color: "var(--kaspilo-text)", fontWeight: 500 },
};

