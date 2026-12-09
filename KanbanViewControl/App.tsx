import * as React from "react";
import { IInputs } from "./generated/ManifestTypes";
import { Board } from "./components";
import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import { BoardContext, ConfigError, QuickFilterFieldConfig, SortFieldConfig, SortDirection, FilterPresetConfig } from "./context/board-context";
import { ColumnItem, ViewItem, ViewEntity } from "./interfaces";
import Loading from "./components/container/loading";
import { Toaster } from "react-hot-toast";
import { useDataverse } from "./hooks/useDataverse";
import { useCardConfig } from "./hooks/useCardConfig";
import { CardConfigContext } from "./context/card-config-context";
import { CardActionsContext } from "./context/card-actions-context";
import { useNavigation } from "./hooks/useNavigation";
import { getColumnValue, isBooleanColumnDataType, isDateColumnDataType, isNumberColumnDataType, toComparableDate, toComparableNumber, isDateInFilterRange, isNumberInFilterRange, parseFieldDisplayNames } from "./lib/utils";
import { unlocatedColumn } from "./lib/constants";
import { getLocaleFromLanguageId, getStrings } from "./lib/strings";
import { getClientUrl, loadWebResourceScript } from "./lib/load-validation-script";
import { Spinner, SpinnerSize } from "@fluentui/react";
import { IDropdownOption } from "@fluentui/react/lib/Dropdown";
import { CardInfo } from "./interfaces";
import { QUICK_FILTER_ALL_KEY, QUICK_FILTER_EMPTY_KEY, QUICK_FILTERS_STORAGE_PREFIX, FILTER_PRESET_PLACEHOLDER_CURRENT_USER, loadStoredQuickFilters, getQuickFilterComparableValue, getCardSortKey, parseDefaultSort, parseQuickFilterFieldsRaw } from "./lib/quick-filters";

/** The board needs every record client-side (grouping, filters, search); it stops paging at this many. */
const MAX_RECORDS = 2500;

interface IProps {
  context: ComponentFramework.Context<IInputs>;
  notificationPosition:
    | "top-center"
    | "top-left"
    | "top-right"
    | "bottom-center"
    | "bottom-left"
    | "bottom-right";
}

const App = ({ context, notificationPosition }: IProps) => {
  // A property's raw value; read into plain variables so hook dependencies stay simple and checkable.
  const rawParam = (name: string): unknown =>
    (context.parameters as unknown as Record<string, { raw?: unknown } | undefined>)[name]?.raw;
  // Local storage scope: keep stored quick filters per table AND view, so board
  // instances on different tables do not share their filters.
  const viewId = (context.parameters?.dataset as { getViewId?: () => string })?.getViewId?.() ?? "";
  const storageEntityType = (context.parameters?.dataset as { getTargetEntityType?: () => string })?.getTargetEntityType?.() ?? "";
  const quickFiltersStorageKey =
    viewId ? `${QUICK_FILTERS_STORAGE_PREFIX}-${storageEntityType}-${viewId}` : null;

  const [isLoading, setIsLoading] = useState(true);
  const [activeView, setActiveView] = useState<ViewItem | undefined>();
  const [columns, setColumns] = useState<ColumnItem[]>([]);
  const [views, setViews] = useState<ViewItem[]>([]);
  const [selectedEntity, setSelectedEntity] = useState<string | undefined>();
  const [activeViewEntity, setActiveViewEntity] = useState<ViewEntity | undefined>();
  const [isOpeningEntity, setIsOpeningEntity] = useState(false);
  const [configErrors, setConfigErrors] = useState<ConfigError[]>([]);
  // Set when the board stopped loading pages at MAX_RECORDS while the view has more.
  const [recordLimit, setRecordLimit] = useState<{ shown: number; total: number } | null>(null);
  const stageRefreshIdsRef = useRef<string[]>([]);
  const markStageRefresh = useCallback((recordId: string) => {
    stageRefreshIdsRef.current = [...stageRefreshIdsRef.current, recordId];
  }, []);
  const [configErrorsDismissed, setConfigErrorsDismissed] = useState(false);
  const [quickFilterValues, setQuickFilterValuesState] = useState<Record<string, string | string[] | null>>(
    () =>
      quickFiltersStorageKey
        ? (loadStoredQuickFilters(quickFiltersStorageKey)?.quickFilterValues ?? {})
        : {}
  );
  const [searchKeyword, setSearchKeyword] = useState(() =>
    quickFiltersStorageKey
      ? (loadStoredQuickFilters(quickFiltersStorageKey)?.searchKeyword ?? "")
      : ""
  );
  const defaultSortRaw = rawParam("defaultSort");
  const defaultSortConfig = useMemo(
    () =>
      parseDefaultSort(defaultSortRaw as string | undefined), [defaultSortRaw]
  );

  const sortFieldsParamForInit = (context.parameters as { sortFields?: { raw?: string } })
    .sortFields?.raw;
  const defaultSortFieldValid = useMemo(() => {
    if (!defaultSortConfig.field) return null;
    const list = parseQuickFilterFieldsRaw(
      sortFieldsParamForInit,
      () => {},
      () => {},
      "sortFields"
    );
    return list.includes(defaultSortConfig.field!) ? defaultSortConfig.field : null;
  }, [defaultSortConfig.field, sortFieldsParamForInit]);

  const [sortByField, setSortByField] = useState<string | null>(() => {
    const stored = quickFiltersStorageKey
      ? loadStoredQuickFilters(quickFiltersStorageKey)
      : null;
    if (stored?.sortByField != null) return stored.sortByField;
    return defaultSortFieldValid;
  });
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
    const stored = quickFiltersStorageKey
      ? loadStoredQuickFilters(quickFiltersStorageKey)
      : null;
    if (stored?.sortByField != null) return stored.sortDirection;
    return defaultSortFieldValid ? defaultSortConfig.direction : "asc";
  });
  const [selectedFilterPresetId, setSelectedFilterPresetId] = useState<string | null>(() =>
    quickFiltersStorageKey
      ? (loadStoredQuickFilters(quickFiltersStorageKey)?.selectedFilterPresetId ?? null)
      : null
  );
  const [currentUserDisplayName, setCurrentUserDisplayName] = useState<string | null>(null);
  const reportedConfigErrorsRef = useRef<Set<string>>(new Set());
  const prevViewIdRef = useRef<string | null>(null);
  const draggingRef = useRef(false);
  const openingRef = useRef(false);
  // Whether a stored filter state existed at first load. Only when it did NOT is a
  // filter preset marked as default applied automatically (default filter).
  const hadStoredFilterStateRef = useRef<boolean>(
    quickFiltersStorageKey ? loadStoredQuickFilters(quickFiltersStorageKey) !== null : false
  );
  const appliedDefaultPresetRef = useRef(false);

  const cardMoveValidationFunctionRaw = rawParam("cardMoveValidationFunction");
  const cardMoveValidationFunctionName = useMemo(() => {
    const raw = cardMoveValidationFunctionRaw;
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    return trimmed || undefined;
  }, [cardMoveValidationFunctionRaw]);

  const cardMoveValidationScriptRaw = rawParam("cardMoveValidationScript");
  const cardMoveValidationScriptName = useMemo(() => {
    const raw = cardMoveValidationScriptRaw;
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    return trimmed || undefined;
  }, [cardMoveValidationScriptRaw]);

  useEffect(() => {
    if (!cardMoveValidationScriptName) return;
    const clientUrl = getClientUrl(context);
    if (!clientUrl) return;
    loadWebResourceScript(clientUrl, cardMoveValidationScriptName).catch(() => {
      // Script load failure: validation will show "function not available" when user tries to move
    });
  }, [context, cardMoveValidationScriptName]);

  const reportConfigError = useCallback((property: string, message: string) => {
    const key = `${property}\n${message}`;
    if (reportedConfigErrorsRef.current.has(key)) return;
    reportedConfigErrorsRef.current.add(key);
    setConfigErrors((prev) => [...prev.filter((e) => e.property !== property), { property, message }]);
  }, []);

  const clearConfigError = useCallback((property: string) => {
    setConfigErrors((prev) => prev.filter((e) => e.property !== property));
    for (const key of reportedConfigErrorsRef.current) {
      if (key.startsWith(`${property}\n`)) reportedConfigErrorsRef.current.delete(key);
    }
  }, []);

  const locale = getLocaleFromLanguageId(
    (context as { userSettings?: { languageId?: number } }).userSettings?.languageId
  );
  const strings = getStrings(locale);
  const { getOptionSets, getBusinessProcessFlows } = useDataverse(context, reportConfigError, clearConfigError);
  const cardConfig = useCardConfig(context, locale, reportConfigError, clearConfigError);
  const { openForm, openEntityInNewTab, openCreateActivityForm, openSharePointFolderInNewTab } = useNavigation(context);
  const { dataset } = context.parameters;
  const showOpenInNewTabButton = (context.parameters as { showOpenInNewTabButton?: { raw?: boolean } }).showOpenInNewTabButton?.raw === true;
  const showCreateActivityButton = (context.parameters as { showCreateActivityButton?: { raw?: boolean } }).showCreateActivityButton?.raw === true;
  const createActivityEntityTypeRaw = (context.parameters as { createActivityEntityType?: { raw?: string } }).createActivityEntityType?.raw?.trim();
  const createActivityEntityType = createActivityEntityTypeRaw !== undefined && createActivityEntityTypeRaw !== "" ? createActivityEntityTypeRaw : "task";
  const showSharePointFolderButton = (context.parameters as { showSharePointFolderButton?: { raw?: boolean } }).showSharePointFolderButton?.raw === true;

  // Key for refresh: derived from current records on each render so that
  // after dataset.refresh() the display updates (even when PCF returns the same reference).
  // shortcut: the first 100 ids in server order, not sorted (sorting every id on every render cost O(n log n));
  // a reorder therefore also changes the key, which only re-runs the card transform.
  const recordIdsInOrder = Object.keys(dataset.records);
  const datasetRecordsKey = `${recordIdsInOrder.length}-${recordIdsInOrder.slice(0, 100).join(",")}`;

  const quickFilterFieldsParam = (context.parameters as { quickFilterFields?: { raw?: string } }).quickFilterFields?.raw;
  const quickFilterFieldsParsed = useMemo(
    () => parseQuickFilterFieldsRaw(quickFilterFieldsParam, reportConfigError, clearConfigError, "quickFilterFields"),
    [quickFilterFieldsParam, reportConfigError, clearConfigError]
  );

  const quickFilterFieldsInPopupParam = (context.parameters as { quickFilterFieldsInPopup?: { raw?: string } }).quickFilterFieldsInPopup?.raw;
  const quickFilterFieldsInPopupSet = useMemo((): Set<string> => {
    const list = parseQuickFilterFieldsRaw(
      quickFilterFieldsInPopupParam,
      reportConfigError,
      clearConfigError,
      "quickFilterFieldsInPopup"
    );
    return new Set(list);
  }, [quickFilterFieldsInPopupParam, reportConfigError, clearConfigError]);

  const sortFieldsParam = (context.parameters as { sortFields?: { raw?: string } }).sortFields?.raw;
  const sortFieldsParsed = useMemo(
    () => parseQuickFilterFieldsRaw(sortFieldsParam, reportConfigError, clearConfigError, "sortFields"),
    [sortFieldsParam, reportConfigError, clearConfigError]
  );

  // Filter presets JSON config: from component property "Filter presets" (filterPresets).
  // Must be set to a static value (JSON array) in the view/form configuration of the component.
  const params = context.parameters as unknown as Record<string, { raw?: string } | undefined>;
  const filterPresetsParamRaw =
    params.filterPresets?.raw ?? params["filterPresets"]?.raw;
  const filterPresetsParam =
    typeof filterPresetsParamRaw === "string" ? filterPresetsParamRaw.trim() : "";
  const filterPresetsConfig = useMemo((): FilterPresetConfig[] => {
    if (!filterPresetsParam) return [];
    try {
      const arr = JSON.parse(filterPresetsParam) as unknown;
      if (!Array.isArray(arr)) return [];
      clearConfigError("filterPresets");
      return arr
        .filter((e): e is FilterPresetConfig => {
          if (!e || typeof e !== "object") return false;
          const id = (e as Record<string, unknown>).id;
          const label = (e as Record<string, unknown>).label;
          const filters = (e as Record<string, unknown>).filters;
          if (typeof id !== "string" || !String(id).trim()) return false;
          if (typeof label !== "string") return false;
          if (filters == null || typeof filters !== "object" || Array.isArray(filters)) return false;
          return true;
        })
        .map((e) => ({
          id: String(e.id).trim(),
          label: String(e.label),
          ...((e as { default?: unknown }).default === true ? { default: true as const } : {}),
          filters: typeof e.filters === "object" && e.filters !== null && !Array.isArray(e.filters)
            ? Object.fromEntries(
                Object.entries(e.filters).map(([k, v]) => {
                  if (Array.isArray(v)) {
                    return [k, (v as unknown[]).map((x) => (x != null ? String(x) : ""))];
                  }
                  if (v != null && typeof v === "object" && "start" in v && "end" in v) {
                    const start = String((v as { start: unknown }).start).trim();
                    const end = String((v as { end: unknown }).end).trim();
                    return [k, start && end ? `custom:${start}|${end}` : ""];
                  }
                  if (v != null) return [k, String(v)];
                  return [k, ""];
                })
              )
            : {},
        }));
    } catch (e) {
      reportConfigError("filterPresets", e instanceof Error ? e.message : String(e));
      return [];
    }
  }, [filterPresetsParam, reportConfigError, clearConfigError]);

  const fieldDisplayNamesRaw = rawParam("fieldDisplayNamesOnCard");
  const fieldDisplayNamesOnCardMap = useMemo(
    () => parseFieldDisplayNames(
      fieldDisplayNamesRaw as string | undefined,
      locale,
      reportConfigError,
      clearConfigError,
    ),
    [fieldDisplayNamesRaw, locale, reportConfigError, clearConfigError]
  );

  const quickFilterFieldsConfig = useMemo((): QuickFilterFieldConfig[] => {
    if (!dataset?.columns) return [];
    const colWithType = dataset.columns as { name: string; displayName?: string; dataType?: string | number }[];
    const records = dataset.records;
    const firstRecord = records && Object.keys(records).length > 0
      ? records[Object.keys(records)[0]]
      : undefined;
    const result = quickFilterFieldsParsed
      .map((name): QuickFilterFieldConfig | null => {
        const col = colWithType.find((c) => c.name === name);
        if (!col) return null;
        const displayName =
          fieldDisplayNamesOnCardMap.get(col.name) ?? col.displayName ?? col.name;
        let isDateField = isDateColumnDataType(col.dataType);
        if (!isDateField && firstRecord) {
          try {
            const raw = firstRecord.getValue(col.name);
            isDateField = raw instanceof Date || (typeof raw === "number" && raw > 1000000000000);
          } catch {
            // ignore
          }
        }
        let isNumberField = isNumberColumnDataType(col.dataType);
        if (!isNumberField && firstRecord) {
          try {
            const raw = firstRecord.getValue(col.name);
            isNumberField = typeof raw === "number" && !Number.isNaN(raw) && raw < 1000000000000;
          } catch {
            // ignore
          }
        }
        const dataTypeStr = typeof col.dataType === "string" ? col.dataType : undefined;
        const isMultiselect = !isBooleanColumnDataType(dataTypeStr);
        const inPopup = quickFilterFieldsInPopupSet.has(col.name);
        return {
          key: col.name,
          text: displayName,
          isMultiselect,
          ...(inPopup ? { inPopup: true as const } : {}),
          ...(isDateField ? { isDateField: true as const } : {}),
          ...(isNumberField ? { isNumberField: true as const } : {}),
        };
      })
      .filter((c): c is QuickFilterFieldConfig => c !== null);
    return result;
  }, [dataset?.columns, dataset?.records, quickFilterFieldsParsed, fieldDisplayNamesOnCardMap, quickFilterFieldsInPopupSet]);

  const sortFieldsConfig = useMemo((): SortFieldConfig[] => {
    if (!dataset?.columns) return [];
    return sortFieldsParsed
      .map((name) => {
        const col = dataset.columns.find((c) => c.name === name);
        if (!col) return null;
        const displayName =
          fieldDisplayNamesOnCardMap.get(col.name) ?? col.displayName ?? col.name;
        return { key: col.name, text: displayName };
      })
      .filter((c): c is SortFieldConfig => c !== null);
  }, [dataset?.columns, sortFieldsParsed, fieldDisplayNamesOnCardMap]);

  const setQuickFilterValue = useCallback((field: string, value: string | string[] | null) => {
    setSelectedFilterPresetId(null);
    const normalized =
      value === QUICK_FILTER_ALL_KEY
        ? null
        : Array.isArray(value) && value.length === 0
          ? null
          : value;
    setQuickFilterValuesState((prev) => ({ ...prev, [field]: normalized }));
  }, []);

  const applyFilterPreset = useCallback(
    (presetId: string | null) => {
      setSelectedFilterPresetId(presetId);
      if (!presetId) {
        // When no preset: clear all quick filters
        setQuickFilterValuesState(() => {
          const next: Record<string, string | string[] | null> = {};
          for (const cfg of quickFilterFieldsConfig) {
            next[cfg.key] = null;
          }
          return next;
        });
        return;
      }
      const preset = filterPresetsConfig.find((p) => p.id === presetId);
      if (preset) {
        setQuickFilterValuesState(() => {
          const next: Record<string, string | string[] | null> = {};
          for (const cfg of quickFilterFieldsConfig) {
            const logicalName = cfg.key.includes(".") ? cfg.key.slice(cfg.key.lastIndexOf(".") + 1) : cfg.key;
            const raw = preset.filters[cfg.key] ?? preset.filters[logicalName];
            if (raw === undefined) {
              next[cfg.key] = null;
            } else if (cfg.isDateField) {
              const val = Array.isArray(raw) ? raw[0] : raw;
              next[cfg.key] = val != null && String(val).trim() !== "" ? String(val).trim() : null;
            } else if (cfg.isNumberField) {
              const val = Array.isArray(raw) ? raw[0] : raw;
              next[cfg.key] = val != null && String(val).trim() !== "" ? String(val).trim() : null;
            } else {
              const arr = Array.isArray(raw) ? raw : [raw];
              const withPlaceholder = arr.map((v) =>
                v === FILTER_PRESET_PLACEHOLDER_CURRENT_USER ? (currentUserDisplayName ?? "") : String(v)
              );
              if (cfg.isMultiselect) {
                next[cfg.key] = withPlaceholder.filter(Boolean).length ? withPlaceholder.filter(Boolean) : null;
              } else {
                next[cfg.key] = withPlaceholder[0] ?? null;
              }
            }
          }
          return next;
        });
      }
    },
    [filterPresetsConfig, quickFilterFieldsConfig, currentUserDisplayName]
  );

  // Default filter: a preset marked "default": true is applied at first load,
  // as long as no stored filter state existed yet.
  // After that the user's stored state wins. The {{currentUser}} placeholder
  // is filled in by the existing re-apply effect once the user name has loaded.
  useEffect(() => {
    if (hadStoredFilterStateRef.current || appliedDefaultPresetRef.current) return;
    const defaultPreset = filterPresetsConfig.find((p) => p.default);
    if (!defaultPreset) return;
    appliedDefaultPresetRef.current = true;
    applyFilterPreset(defaultPreset.id);
  }, [filterPresetsConfig, applyFilterPreset]);

  // Forget reported config errors whenever one of the parsed properties changes.
  const configSignature = [
    "filteredBusinessProcessFlows",
    "businessProcessFlowStepOrder",
    "hiddenFieldsOnCard",
    "htmlFieldsOnCard",
    "allowedHtmlTagsOnCard",
    "allowedHtmlAttributesOnCard",
    "booleanFieldHighlights",
    "fieldWidthsOnCard",
    "showEmailAndPhoneAsLinks",
    "ellipsisFieldsOnCard",
    "lineBreakFieldsOnCard",
    "fieldMaxHeightOnCard",
    "fieldDisplayNamesOnCard",
    "quickFilterFields",
    "sortFields"
  ].map((name) => String(rawParam(name) ?? "")).join("") + `${filterPresetsParam ?? ""}`;
  useEffect(() => {
    reportedConfigErrorsRef.current.clear();
  }, [configSignature]);

  // Load current user display name (for {{currentUser}} placeholder in filter presets)
  useEffect(() => {
    const userSettings = (context as { userSettings?: { userId?: string } }).userSettings;
    const userId = userSettings?.userId;
    if (!userId || !context.webAPI) return;
    context.webAPI
      .retrieveRecord("systemuser", userId, "?$select=fullname")
      .then((user: { fullname?: string }) => {
        const name = user?.fullname;
        setCurrentUserDisplayName(typeof name === "string" ? name : null);
      })
      .catch(() => setCurrentUserDisplayName(null));
  }, [context]);

  // Re-apply preset with {{currentUser}} once the user name is loaded
  useEffect(() => {
    if (!currentUserDisplayName || !selectedFilterPresetId) return;
    const preset = filterPresetsConfig.find((p) => p.id === selectedFilterPresetId);
    if (!preset) return;
    const hasPlaceholder = (v: string | string[]) =>
      v === FILTER_PRESET_PLACEHOLDER_CURRENT_USER ||
      (Array.isArray(v) && v.includes(FILTER_PRESET_PLACEHOLDER_CURRENT_USER));
    if (!Object.values(preset.filters).some(hasPlaceholder)) return;
    setQuickFilterValuesState((prev) => {
      const next = { ...prev };
      for (const cfg of quickFilterFieldsConfig) {
        const logicalName = cfg.key.includes(".") ? cfg.key.slice(cfg.key.lastIndexOf(".") + 1) : cfg.key;
        const val = preset.filters[cfg.key] ?? preset.filters[logicalName];
        if (val === FILTER_PRESET_PLACEHOLDER_CURRENT_USER) {
          next[cfg.key] = cfg.isMultiselect ? [currentUserDisplayName] : currentUserDisplayName;
        } else if (Array.isArray(val) && val.includes(FILTER_PRESET_PLACEHOLDER_CURRENT_USER)) {
          next[cfg.key] = val.map((v) => (v === FILTER_PRESET_PLACEHOLDER_CURRENT_USER ? currentUserDisplayName : v));
          if (!cfg.isMultiselect && next[cfg.key] && Array.isArray(next[cfg.key])) {
            next[cfg.key] = (next[cfg.key] as string[])[0] ?? null;
          }
        }
      }
      return next;
    });
  }, [currentUserDisplayName, selectedFilterPresetId, filterPresetsConfig, quickFilterFieldsConfig]);

  // On view change (different Dataverse view): load stored quick filters for this view
  useEffect(() => {
    if (!quickFiltersStorageKey) return;
    if (prevViewIdRef.current !== null && prevViewIdRef.current !== viewId) {
      const stored = loadStoredQuickFilters(quickFiltersStorageKey);
      if (stored) {
        setQuickFilterValuesState(stored.quickFilterValues);
        setSearchKeyword(stored.searchKeyword);
        setSortByField(stored.sortByField);
        setSortDirection(stored.sortDirection);
        setSelectedFilterPresetId(stored.selectedFilterPresetId);
      }
    }
    prevViewIdRef.current = viewId;
  }, [viewId, quickFiltersStorageKey]);

  // Persist quick filters to local storage on change (only for current view)
  useEffect(() => {
    if (!quickFiltersStorageKey) return;
    try {
      localStorage.setItem(
        quickFiltersStorageKey,
        JSON.stringify({
          quickFilterValues,
          searchKeyword,
          sortByField,
          sortDirection,
          selectedFilterPresetId,
        })
      );
    } catch {
      // Local storage full or not available
    }
  }, [quickFiltersStorageKey, quickFilterValues, searchKeyword, sortByField, sortDirection, selectedFilterPresetId]);

  const openFormWithLoading = useCallback(async (entityName: string, id?: string) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setIsOpeningEntity(true);
    try {
      await openForm(entityName, id);
    } finally {
      openingRef.current = false;
      setIsOpeningEntity(false);
    }
  }, [openForm]);

  const filterRecords = useCallback(
    (activeView: ViewItem, quickFilterFieldsList: string[]) => {
      const columns = dataset.columns;
      // Lookups built once per call instead of find() per record -> avoids O(n^2):
      // - stage per record id (BPF views only)
      // - column per field name (for the quick filter fields)
      const bpfStageById =
        activeView.type === "BPF" && activeView.records
          ? new Map(activeView.records.map((r) => [r.id, r.stageName]))
          : null;
      const columnByName = new Map(columns.map((c) => [c.name, c]));

      return Object.entries(dataset.records).map(([id, record]) => {
        // Mutate one target object instead of a {...acc} spread per column (avoids O(columns^2)).
        const cardData: Record<string, unknown> = { id };

        columns.forEach((col, index) => {
          if (col.name === activeView.key) {
            // Match on the numeric option set value (language independent), not on the
            // displayed label, so the column a card lands in does not depend on the language
            // the stringmap values are maintained or translated in.
            const rawValue = record.getValue(col.name);
            const targetColumn =
              activeView.columns !== undefined
                ? activeView.columns.find(
                    (column) => rawValue != null && String(column.id) === String(rawValue)
                  )
                : { id: null };
            cardData.column = targetColumn ? targetColumn.id : "unallocated";
          }

          if (activeView.type === "BPF") {
            cardData.column = bpfStageById?.get(id) ?? "";
          }

          const name = index === 0 ? "title" : col.name;
          const hasDisplayName = col.displayName != null && String(col.displayName).trim() !== "";

          if (!hasDisplayName) {
            return;
          }

          cardData[name] = getColumnValue(record, col);

          const rawColVal = record.getValue(col.name);
          const isDateValue =
            rawColVal instanceof Date ||
            (typeof rawColVal === "number" && rawColVal > 1000000000000);
          const isNumericValue =
            typeof rawColVal === "number" && !Number.isNaN(rawColVal) && rawColVal < 1000000000000;
          if (
            isDateValue ||
            isDateColumnDataType((col as { dataType?: string | number }).dataType)
          ) {
            if (rawColVal !== null && rawColVal !== undefined) {
              cardData[`${col.name}Raw`] = rawColVal;
            }
          }
          if (
            isNumericValue ||
            isNumberColumnDataType((col as { dataType?: string | number }).dataType)
          ) {
            if (rawColVal !== null && rawColVal !== undefined) {
              cardData[`${col.name}Raw`] = rawColVal;
            }
          }
        });

        for (const fieldName of quickFilterFieldsList) {
          const col = columnByName.get(fieldName);
          if (col && !(col.name in cardData)) {
            cardData[col.name] = getColumnValue(record, col);
          }
        }

        // Precomputed, already lowercased search text: formatted values only, NO
        // raw duplicates (date/number) and no id/column. Saves rebuilding every card's text
        // on each keystroke, and avoids false hits on
        // raw date strings (e.g. "GMT", English month names).
        const searchParts: string[] = [];
        for (const key of Object.keys(cardData)) {
          if (key === "id" || key === "column" || key.endsWith("Raw")) continue;
          searchParts.push(getQuickFilterComparableValue(cardData[key]));
        }
        cardData.__search = searchParts.join(" ").toLowerCase();

        return cardData;
      });
    },
    [dataset.records, dataset.columns]
  );

  // Raw record -> card transform, memoised: re-runs ONLY when the data
  // (filterRecords depends on dataset.records/columns), the view or the quick filter fields
  // change. NOT on filter/sort/search input -> card objects keep
  // their identity (needed for React.memo on the cards).
  const transformedCards = useMemo<Record<string, unknown>[]>(() => {
    if (activeView === undefined || activeView.columns === undefined) return [];
    return filterRecords(activeView, quickFilterFieldsParsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- datasetRecordsKey re-runs the transform when PCF keeps the records reference after a refresh
  }, [filterRecords, activeView, quickFilterFieldsParsed, datasetRecordsKey]);

  // Quick filter dropdown options: depend ONLY on the transformed cards and
  // the filter configuration, not on selection/search/sort. Hence memoised (no
  // setState in handleViewChange) -> no needless recomputation and no extra
  // board re-render/reflow on each filter/sort/search input.
  const quickFilterOptions = useMemo<Record<string, IDropdownOption[]>>(() => {
    const optionsByField: Record<string, IDropdownOption[]> = {};
    for (const cfg of quickFilterFieldsConfig) {
      if (cfg.isDateField || cfg.isNumberField) continue;
      const values = new Set<string>();
      let hasEmpty = false;
      for (const card of transformedCards) {
        const v = getQuickFilterComparableValue(card[cfg.key]);
        if (v === "") hasEmpty = true;
        else values.add(v);
      }
      const valueOptions = Array.from(values)
        .sort((a, b) => a.localeCompare(b))
        .map((val) => ({ key: val, text: val }));
      optionsByField[cfg.key] = [
        { key: QUICK_FILTER_ALL_KEY, text: strings.quickFilterAll },
        ...(hasEmpty ? [{ key: QUICK_FILTER_EMPTY_KEY, text: strings.quickFilterEmpty }] : []),
        ...valueOptions,
      ];
    }
    return optionsByField;
  }, [transformedCards, quickFilterFieldsConfig, strings]);

  // Checks whether a card passes the quick filters. `exceptKey` leaves out ONE field,
  // for that field's faceted counts, so its own selection is not counted.
  const cardPassesQuickFilters = useCallback(
    (card: any, exceptKey?: string) => {
      for (const cfg of quickFilterFieldsConfig) {
        if (cfg.key === exceptKey) continue;
        const selected = quickFilterValues[cfg.key];
        if (cfg.isDateField) {
          const dateFilterVal = selected == null || Array.isArray(selected) ? null : selected;
          if (dateFilterVal === null || dateFilterVal === "") continue;
          const recordDate = toComparableDate(card[`${cfg.key}Raw`] ?? card[cfg.key]);
          if (!isDateInFilterRange(recordDate, dateFilterVal)) return false;
          continue;
        }
        if (cfg.isNumberField) {
          const numFilterVal = selected == null || Array.isArray(selected) ? null : selected;
          if (numFilterVal === null || numFilterVal === "") continue;
          const recordNum = toComparableNumber(card[`${cfg.key}Raw`] ?? card[cfg.key]);
          if (!isNumberInFilterRange(recordNum, numFilterVal)) return false;
          continue;
        }
        const cardVal = getQuickFilterComparableValue(card[cfg.key]);
        if (cfg.isMultiselect) {
          const arr = Array.isArray(selected) ? selected : null;
          if (!arr || arr.length === 0) continue;
          if (arr.includes(QUICK_FILTER_EMPTY_KEY)) {
            if (cardVal !== "") return false;
          } else if (!arr.includes(cardVal)) {
            return false;
          }
        } else {
          if (selected == null || selected === "") continue;
          if (selected === QUICK_FILTER_EMPTY_KEY) {
            if (cardVal !== "") return false;
          } else if (cardVal !== selected) {
            return false;
          }
        }
      }
      return true;
    },
    [quickFilterFieldsConfig, quickFilterValues]
  );

  const searchTrimmedLower = searchKeyword.trim().toLowerCase();
  const cardMatchesSearch = useCallback(
    (card: any) => !searchTrimmedLower || String(card.__search ?? "").includes(searchTrimmedLower),
    [searchTrimmedLower]
  );

  // Faceted counts: per quick filter value, the number of cards that would remain
  // if that value were chosen on top of the other active filters and the search.
  // (Nur Nicht-Datum/Nicht-Zahl-Felder haben Wertelisten.)
  const quickFilterCounts = useMemo<Record<string, Record<string, number>>>(() => {
    const result: Record<string, Record<string, number>> = {};
    for (const cfg of quickFilterFieldsConfig) {
      if (cfg.isDateField || cfg.isNumberField) continue;
      const counts: Record<string, number> = {};
      for (const card of transformedCards) {
        if (!cardPassesQuickFilters(card, cfg.key)) continue;
        if (!cardMatchesSearch(card)) continue;
        const v = getQuickFilterComparableValue(card[cfg.key]);
        const key = v === "" ? QUICK_FILTER_EMPTY_KEY : v;
        counts[key] = (counts[key] ?? 0) + 1;
      }
      result[cfg.key] = counts;
    }
    return result;
  }, [transformedCards, quickFilterFieldsConfig, cardPassesQuickFilters, cardMatchesSearch]);

  const handleViewChange = useCallback(() => {
    if (activeView === undefined || activeView.columns === undefined) return;

    const allCards: any[] = transformedCards;

    const filteredCards = allCards.filter(
      (card: any) => cardPassesQuickFilters(card) && cardMatchesSearch(card)
    );

    let activeColumns = activeView?.columns ?? [];
    if (
      activeView.type != "BPF" &&
      filteredCards.some(
        (card: any) =>
          // The card could not be put in a column (e.g. an option value without a
          // matching column label) -> it must show in the Unallocated column
          // instead of disappearing.
          card?.column === unlocatedColumn.id ||
          !(activeView.key in card) ||
          card[activeView.key]?.value === ""
      )
    ) {
      activeColumns = [unlocatedColumn, ...activeColumns];
    }

    let columns = activeColumns.map((col) => {
      return {
        ...col,
        cards: filteredCards.filter((card: any) => card?.column == col.id),
      };
    });

    if (sortByField) {
      columns = columns.map((col) => {
        const sortedCards = [...(col.cards ?? [])].sort((a: any, b: any) => {
          const ka = getCardSortKey(a, sortByField);
          const kb = getCardSortKey(b, sortByField);
          if (ka.empty && kb.empty) return 0;
          if (ka.empty) return 1;
          if (kb.empty) return -1;
          const cmp =
            typeof ka.comparable === "number" && typeof kb.comparable === "number"
              ? ka.comparable - kb.comparable
              : String(ka.comparable).localeCompare(String(kb.comparable), undefined, { numeric: true });
          return sortDirection === "asc" ? cmp : -cmp;
        });
        return { ...col, cards: sortedCards };
      });
    }

    setColumns(columns);
  }, [
    transformedCards,
    activeView,
    cardPassesQuickFilters,
    cardMatchesSearch,
    sortByField,
    sortDirection,
  ]);

  useEffect(() => {
    handleViewChange();
  }, [handleViewChange]);

  const handleColumnsChange = async () => {
    const recordIds = Object.keys(dataset.records);
    if (recordIds.length <= 0) {
      setIsLoading(false);
      return;
    }

    const paging0 = context.parameters.dataset.paging;
    if (paging0 != null && paging0.hasNextPage == true && recordIds.length < MAX_RECORDS) {
      // Raise the page size for the remaining pages: the board needs ALL records
      // client-side (grouping/filters/sorting/search). The default page size is
      // capped at 250 by the Dynamics setting "Records per page" and would
      // otherwise mean many sequential round trips. This way the rest comes in as few
      // requests as possible. setPageSize is called defensively (not typed in every SDK version).
      const paging = context.parameters.dataset.paging as
        typeof context.parameters.dataset.paging & { setPageSize?: (pageSize: number) => void };
      paging.setPageSize?.(MAX_RECORDS);
      paging.loadNextPage();
      return;
    }
    setRecordLimit(paging0?.hasNextPage ? { shown: recordIds.length, total: paging0.totalResultCount ?? -1 } : null);

    // Load the metadata only once every page is in (otherwise getOptionSets would run
    // and be thrown away on each paging round). Option sets and BPF are independent
    // -> load them in parallel, so the latency is the larger of the two, not their sum.
    const disableBpf =
      (context.parameters as { disableBusinessProcessFlows?: { raw?: boolean } })
        .disableBusinessProcessFlows?.raw === true;
    const [options, process] = await Promise.all([
      getOptionSets(undefined),
      disableBpf
        ? Promise.resolve([])
        : getBusinessProcessFlows(dataset.getTargetEntityType(), recordIds, stageRefreshIdsRef.current.splice(0)),
    ]);
    const allViews = [...(options ?? []), ...(process ?? [])];

    if (allViews === undefined) {
      setIsLoading(false);
      return;
    }

    setViews(allViews);

    const defaultView = context.parameters.defaultView?.raw;

    // Functional update: the view the user picked while the metadata loaded wins over this closure's
    // activeView. The handleViewChange effect rebuilds the columns once the new view is set.
    setActiveView((current) => {
      if (!current) {
        return (defaultView ? allViews.find((view) => view.text == defaultView) : undefined) ?? allViews[0];
      }
      return allViews.find((view) => view.key === current.key) ?? allViews[0];
    });

    setIsLoading(false);
  };

  useEffect(() => {
    setSelectedEntity(dataset.getTargetEntityType());
    handleColumnsChange();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the dataset's columns change (initial load, paging, refresh)
  }, [context.parameters.dataset.columns]);

  // Reset the dismissal when configuration errors are new or changed, so that
  // a banner closed earlier shows again for a new error.
  const configErrorsSignature = configErrors.map((e) => `${e.property}:${e.message}`).join("|");
  useEffect(() => {
    setConfigErrorsDismissed(false);
  }, [configErrorsSignature]);

  // Stable value for the cards (see card-actions-context.ts): changes only with
  // context/activeView/callback/flag changes, NOT with filter/sort/search.
  const cardActions = useMemo(
    () => ({
      locale,
      context,
      activeView,
      openFormWithLoading,
      openEntityInNewTab,
      showOpenInNewTabButton,
      showCreateActivityButton,
      createActivityEntityType,
      openCreateActivityForm,
      showSharePointFolderButton,
      openSharePointFolderInNewTab,
    }),
    [
      locale,
      context,
      activeView,
      openFormWithLoading,
      openEntityInNewTab,
      showOpenInNewTabButton,
      showCreateActivityButton,
      createActivityEntityType,
      openCreateActivityForm,
      showSharePointFolderButton,
      openSharePointFolderInNewTab,
    ]
  );

  if (isLoading) {
    return <Loading label={getStrings(locale).loadingLabel} />;
  }

  return (
    <BoardContext.Provider
      value={{
        locale,
        context,
        views,
        activeView,
        setActiveView,
        columns,
        setColumns,
        activeViewEntity,
        setActiveViewEntity,
        selectedEntity,
        draggingRef,
        isOpeningEntity,
        openFormWithLoading,
        markStageRefresh,
        openEntityInNewTab,
        showOpenInNewTabButton,
        showCreateActivityButton,
        createActivityEntityType,
        openCreateActivityForm,
        showSharePointFolderButton,
        openSharePointFolderInNewTab,
        configErrors,
        reportConfigError,
        clearConfigError,
        quickFilterFieldsConfig,
        quickFilterValues,
        setQuickFilterValue,
        quickFilterOptions,
        quickFilterCounts,
        searchKeyword,
        setSearchKeyword,
        sortFieldsConfig,
        sortByField,
        setSortByField,
        sortDirection,
        setSortDirection,
        filterPresetsConfig,
        selectedFilterPresetId,
        applyFilterPreset,
        cardMoveValidationFunctionName,
      }}
    >
      <CardConfigContext.Provider value={cardConfig}>
      <CardActionsContext.Provider value={cardActions}>
      <div className="app-content-wrapper">
        {configErrors.length > 0 && !configErrorsDismissed && (
          <div className="config-errors-banner" role="alert">
            <button
              type="button"
              className="config-errors-dismiss"
              aria-label={strings.configErrorsDismiss}
              title={strings.configErrorsDismiss}
              onClick={() => setConfigErrorsDismissed(true)}
            >
              ×
            </button>
            <strong>{strings.configErrorsTitle}</strong>
            <p className="config-errors-hint">{strings.configErrorsHint}</p>
            <ul>
              {configErrors.map((err, i) => (
                <li key={i}>
                  <strong>{err.property}</strong>: {err.message}
                </li>
              ))}
            </ul>
          </div>
        )}
        {recordLimit && (
          <div className="record-limit-banner" role="status">
            {strings.recordLimitReached(recordLimit.shown, recordLimit.total)}
          </div>
        )}
        <Board />
        {isOpeningEntity && (
          <div className="opening-entity-overlay" aria-busy="true" aria-live="polite">
            <Spinner label={getStrings(locale).openingRecordLabel} size={SpinnerSize.large} />
          </div>
        )}
      </div>
      <Toaster
        position={notificationPosition}
        reverseOrder={false}
        toastOptions={{
          style: { borderRadius: 4, padding: 16 },
          duration: 5000,
        }}
      />
      </CardActionsContext.Provider>
      </CardConfigContext.Provider>
    </BoardContext.Provider>
  );
};

export default App;
