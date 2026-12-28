"use client";

import {
  colorSchemeDark,
  colorSchemeLight,
  themeQuartz,
} from "ag-grid-community";
import { useMemo } from "react";
import { useTheme } from "next-themes";

export type GridDensity = "compact" | "default" | "comfortable";

const DENSITY_STORAGE_KEY = "pip-grid-density";

export function loadGridDensity(): GridDensity {
  try {
    const v = localStorage.getItem(DENSITY_STORAGE_KEY);
    if (v === "compact" || v === "comfortable" || v === "default") return v;
  } catch {
    // ignore
  }
  return "default";
}

export function saveGridDensity(density: GridDensity) {
  try {
    localStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // ignore
  }
}

export function rowHeightForDensity(density: GridDensity): number {
  switch (density) {
    case "compact":
      return 32;
    case "comfortable":
      return 40;
    default:
      return 36;
  }
}

function buildTheme(dark: boolean, rowHeight: number) {
  return themeQuartz
    .withPart(dark ? colorSchemeDark : colorSchemeLight)
    .withParams({
      fontFamily: { googleFont: "Inter" },
      fontSize: 13,
      headerHeight: 36,
      rowHeight,
      headerFontSize: 12,
      headerFontWeight: 500,
      headerTextColor: "#71717a",
      borderColor: dark ? "#27272a" : "#e4e4e7",
      backgroundColor: dark ? "#09090b" : "#ffffff",
      foregroundColor: dark ? "#fafafa" : "#18181b",
      rowHoverColor: dark ? "rgba(255,255,255,0.04)" : "#fafafa",
      selectedRowBackgroundColor: dark
        ? "rgba(79, 70, 229, 0.2)"
        : "rgba(79, 70, 229, 0.08)",
      rowBorder: { width: 1, color: dark ? "#27272a" : "#e4e4e7" },
      columnBorder: false,
      headerColumnBorder: false,
      wrapperBorder: false,
      accentColor: "#4f46e5",
      checkboxCheckedBackgroundColor: "#4f46e5",
      dataFontSize: 13,
    });
}

export function useProspectsGridTheme(density: GridDensity) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const rowHeight = rowHeightForDensity(density);

  return useMemo(() => buildTheme(dark, rowHeight), [dark, rowHeight]);
}