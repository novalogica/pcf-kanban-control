import { createContext } from "react";
import { ViewItem } from "../interfaces";
import { IInputs } from "../generated/ManifestTypes";

/**
 * Context with the (mostly stable) values cards and card fields need:
 * navigation callbacks, display flags and the PCF context object.
 *
 * Kept apart from BoardContext on purpose: BoardContext holds values that change often
 * (columns, quickFilterValues, searchKeyword, ...), new on every filter/sort/
 * search input. If the cards consumed that context they would re-render on every
 * such interaction. Since CardActionsContext stays stable during those interactions
 * (only context/activeView/callbacks), React.memo on the cards takes effect.
 */
export interface ICardActionsContext {
  /** App locale (e.g. "en", "de") for localised UI strings on the card. */
  locale: string;
  context: ComponentFramework.Context<IInputs>;
  activeView: ViewItem | undefined;
  openFormWithLoading: (entityName: string, id?: string) => Promise<void>;
  openEntityInNewTab: (entityName: string, id: string) => void;
  showOpenInNewTabButton: boolean;
  showCreateActivityButton: boolean;
  createActivityEntityType: string;
  openCreateActivityForm: (activityEntityName: string, parentEntityName: string, parentId: string, parentName?: string) => Promise<void>;
  showSharePointFolderButton: boolean;
  openSharePointFolderInNewTab: (entityName: string, id: string, recordDisplayName?: string | null) => Promise<void>;
}

export const CardActionsContext = createContext<ICardActionsContext>(undefined!);
