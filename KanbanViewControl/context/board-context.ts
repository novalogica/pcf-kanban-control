import { createContext } from "react";
import { ColumnItem, ViewEntity, ViewItem } from "../interfaces";
import { IInputs } from "../generated/ManifestTypes";
import { IDropdownOption } from "@fluentui/react/lib/Dropdown";

export interface ConfigError {
  property: string;
  message: string;
}

export interface QuickFilterFieldConfig {
  key: string;
  text: string;
  /** true = multiselect filter (all except Boolean); false = single select (Boolean) */
  isMultiselect: boolean;
  /** true = filter is shown in a popup (e.g. "More filters") to save space; false = inline */
  inPopup?: boolean;
  /** true = DateTime/DateOnly field: use date filter UI (today, last 7/30 days, custom range) */
  isDateField?: boolean;
  /** true = numeric/currency field: use number filter UI (gt, lt, between) */
  isNumberField?: boolean;
}

export interface SortFieldConfig {
  key: string;
  text: string;
}

/** Filter preset from JSON config: id, display label, field -> filter value(s). Value per field: string (single) or string[] (multiselect). */
export interface FilterPresetConfig {
  id: string;
  label: string;
  filters: Record<string, string | string[]>;
  /** When true, this preset is applied automatically on first load (no stored filter state yet). */
  default?: boolean;
}

export type SortDirection = "asc" | "desc";

/** Locale string (e.g. "en", "de") derived from context.userSettings.languageId (LCID). Used for UI strings. */
export type Locale = string;

interface IBoardContext {
  /** App language locale (e.g. "en", "de") so the control can show localized strings. */
  locale: Locale,
  context: ComponentFramework.Context<IInputs>,
  activeView: ViewItem | undefined,
  setActiveView: React.Dispatch<React.SetStateAction<ViewItem | undefined>>,
  views: ViewItem[],
  columns: ColumnItem[],
  setColumns: React.Dispatch<React.SetStateAction<ColumnItem[]>>,
  activeViewEntity: ViewEntity | undefined,
  setActiveViewEntity: React.Dispatch<React.SetStateAction<ViewEntity | undefined>>,
  selectedEntity: string | undefined,
  /** Ref: true while dragging; used to avoid opening form on card click after a drag */
  draggingRef: React.MutableRefObject<boolean>,
  /** true while an entity form is being opened (popup); blocks further clicks and shows loading */
  isOpeningEntity: boolean,
  /** Opens entity form with loading state; prevents multiple opens */
  openFormWithLoading: (entityName: string, id?: string) => Promise<void>,
  /** After a BPF card was opened to change its stage: the next refresh re-reads only this record's stage. */
  markStageRefresh: (recordId: string) => void,
  /** Opens entity record in a new browser tab (_blank). Only used when showOpenInNewTabButton is true. */
  openEntityInNewTab: (entityName: string, id: string) => void,
  /** When true, show the "open in new tab" button on each card (top right). */
  showOpenInNewTabButton: boolean,
  /** When true, show the "create activity" button on each card (next to open in new tab). */
  showCreateActivityButton: boolean,
  /** Logical name of the activity entity to create (e.g. task, appointment). Default task. */
  createActivityEntityType: string,
  /** Opens quick create (or create) form for an activity linked to the given record. */
  openCreateActivityForm: (activityEntityName: string, parentEntityName: string, parentId: string, parentName?: string) => Promise<void>,
  /** When true, show the SharePoint folder button on each card (next to other action buttons). */
  showSharePointFolderButton: boolean,
  /** Opens the related SharePoint folder in a new browser tab (auto-resolved; if none exists, creates one like the Documents tab). Optional recordDisplayName used when creating the location. */
  openSharePointFolderInNewTab: (entityName: string, id: string, recordDisplayName?: string | null) => Promise<void>,
  /** Reported JSON/configuration validation errors (property name + message) */
  configErrors: ConfigError[],
  /** Reports a configuration error (e.g. invalid JSON); stored only once per property/message */
  reportConfigError: (property: string, message: string) => void,
  /** Clears reported errors for a property (e.g. when parse succeeds after fix) */
  clearConfigError: (property: string) => void,
  /** Quick filter: fields configured for filtering (from backend) */
  quickFilterFieldsConfig: QuickFilterFieldConfig[],
  /** Quick filter: current value per field. Multiselect fields: string[] | null; Boolean: string | null */
  quickFilterValues: Record<string, string | string[] | null>,
  /** Quick filter: set value for a field; null = no filter. Multiselect: string[] | null, otherwise string | null */
  setQuickFilterValue: (field: string, value: string | string[] | null) => void,
  /** Quick filter: options per field (distinct values from data) */
  quickFilterOptions: Record<string, IDropdownOption[]>,
  /** Quick filter: facetted counts per field -> per value key -> number of cards that would
   *  remain if that value were selected on top of the other active filters + search. */
  quickFilterCounts: Record<string, Record<string, number>>,
  /** Custom full-text search: search term for all card fields */
  searchKeyword: string,
  /** Set search term; empty string = no search */
  setSearchKeyword: (value: string) => void,
  /** Sort: configured fields to choose from */
  sortFieldsConfig: SortFieldConfig[],
  /** Currently selected sort field (logicalName) or null = no sort */
  sortByField: string | null,
  /** Set sort field */
  setSortByField: (field: string | null) => void,
  /** Sort direction: ascending / descending */
  sortDirection: SortDirection,
  /** Set sort direction */
  setSortDirection: (dir: SortDirection) => void,
  /** Filter presets from config (JSON) */
  filterPresetsConfig: FilterPresetConfig[],
  /** Currently selected filter preset (id) or null = no preset */
  selectedFilterPresetId: string | null,
  /** Select preset and apply filters; null = deselect preset (filters remain unchanged) */
  applyFilterPreset: (presetId: string | null) => void,
  /** Optional name of a global JavaScript function that is called before a card is moved between columns. */
  cardMoveValidationFunctionName?: string,
}

export const BoardContext = createContext<IBoardContext>(undefined!);