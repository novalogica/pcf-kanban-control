/** Quick filter, filter preset and sort helpers of the board (moved out of App.tsx). */
import { SortDirection } from "../context/board-context";
import { CardInfo } from "../interfaces";

export const QUICK_FILTER_ALL_KEY = "__all__";
export const QUICK_FILTER_EMPTY_KEY = "__empty__";
export const QUICK_FILTERS_STORAGE_PREFIX = "pcf-kanban-quickfilters";

/**
 * Filter presets: JSON configuration via component property "Filter presets" (filterPresets).
 * Format: Array of { id: string, label: string, filters: Record<fieldLogicalName, filterValue> }.
 * filterValue must match the values in the quick filter dropdowns.
 *
 * Placeholder for current user (e.g. for ownerid in "My Opportunities"):
 * Use "{{currentUser}}" in filters – replaced at runtime by the display name
 * of the signed-in user (Dataverse systemuser.fullname).
 *
 * Example for the property in the form editor:
 * [{"id":"open","label":"Open","filters":{"statuscode":"1"}},{"id":"my-opportunities","label":"My Opportunities","filters":{"ownerid":"{{currentUser}}"}}]
 */

/** Placeholder in filter presets: replaced by the current user's display name (e.g. for ownerid). */
export const FILTER_PRESET_PLACEHOLDER_CURRENT_USER = "{{currentUser}}";

export interface StoredQuickFilters {
  quickFilterValues: Record<string, string | string[] | null>;
  searchKeyword: string;
  sortByField: string | null;
  sortDirection: SortDirection;
  selectedFilterPresetId: string | null;
}

export function loadStoredQuickFilters(storageKey: string): StoredQuickFilters | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const qfv = parsed.quickFilterValues;
    const presetId =
      parsed.selectedFilterPresetId !== undefined && parsed.selectedFilterPresetId !== null
        ? String(parsed.selectedFilterPresetId)
        : null;
    return {
      quickFilterValues:
        qfv && typeof qfv === "object" && qfv !== null && !Array.isArray(qfv)
          ? (qfv as Record<string, string | string[] | null>)
          : {},
      searchKeyword: typeof parsed.searchKeyword === "string" ? parsed.searchKeyword : "",
      sortByField:
        parsed.sortByField !== undefined && parsed.sortByField !== null
          ? String(parsed.sortByField)
          : null,
      sortDirection:
        parsed.sortDirection === "asc" || parsed.sortDirection === "desc"
          ? (parsed.sortDirection as SortDirection)
          : "asc",
      selectedFilterPresetId: presetId,
    };
  } catch {
    return null;
  }
}

export function getQuickFilterComparableValue(fieldValue: unknown): string {
  if (fieldValue == null || fieldValue === "") return "";
  if (typeof fieldValue === "object" && fieldValue !== null && "value" in fieldValue) {
    const v = (fieldValue as CardInfo).value;
    if (v == null) return "";
    if (typeof v === "object" && v !== null && "name" in v) return String((v as { name?: string }).name ?? "");
    return String(v);
  }
  return String(fieldValue);
}

/** Sort key per card: empty always goes last (regardless of asc/desc). */
export function getCardSortKey(card: Record<string, unknown>, sortByField: string): { comparable: number | string; empty: boolean } {
  // Use the raw value when present (set in filterRecords as `${field}Raw` for number,
  // currency and date fields) -> correct numeric or chronological sorting instead of
  // a formatted string such as "1.234,56 €" or "14.07.2026".
  const raw = card[`${sortByField}Raw`];
  if (typeof raw === "number" && !Number.isNaN(raw)) {
    return { comparable: raw, empty: false };
  }
  if (raw instanceof Date) {
    return { comparable: raw.getTime(), empty: false };
  }
  // Fallback: formatierter Textwert (String-Vergleich, numeric-aware in handleViewChange).
  const va = getQuickFilterComparableValue(card[sortByField]);
  const empty = va == null || String(va).trim() === "";
  return { comparable: va ?? "", empty };
}

export interface DefaultSortConfig {
  field: string | null;
  direction: SortDirection;
}

export function parseDefaultSort(raw: string | undefined): DefaultSortConfig {
  if (!raw?.trim()) return { field: null, direction: "asc" };
  try {
    const o = JSON.parse(raw.trim()) as { field?: string; direction?: string };
    const field =
      o?.field != null && typeof o.field === "string" && o.field.trim()
        ? o.field.trim()
        : null;
    const direction =
      o?.direction === "desc" || o?.direction === "asc" ? o.direction : "asc";
    return { field, direction };
  } catch {
    return { field: null, direction: "asc" };
  }
}

export function parseQuickFilterFieldsRaw(
  raw: string | undefined,
  reportError: (property: string, message: string) => void,
  clearError: (property: string) => void,
  propertyName: string
): string[] {
  if (!raw?.trim()) return [];
  const trimmed = raw.trim();
  try {
    if (trimmed.startsWith("[")) {
      const arr = JSON.parse(trimmed) as unknown;
      clearError(propertyName);
      return Array.isArray(arr) ? arr.map((s) => String(s).trim()).filter(Boolean) : [];
    }
    return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  } catch (e) {
    if (trimmed.startsWith("[")) {
      reportError(propertyName, e instanceof Error ? e.message : String(e));
    }
    return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
  }
}
