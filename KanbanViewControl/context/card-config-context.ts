import * as React from "react";

/** Highlight position on the card: left/right edge or diagonal corner. */
export type HighlightType =
  | "left"
  | "right"
  | "cornerTopRight"
  | "cornerBottomRight"
  | "cornerTopLeft"
  | "cornerBottomLeft";

export interface BooleanFieldHighlightConfig {
  logicalName: string;
  color: string;
  /** Highlight type: left/right edge or diagonal corner. Default "left". The first match per type wins. */
  type?: HighlightType;
}

export interface FieldWidthConfig {
  logicalName: string;
  width: number;
}

/**
 * Card configuration parsed once and bundled (from the component properties).
 * Built centrally in App.tsx by useCardConfig() and handed to every card through the
 * context, so the JSON parsing is not repeated per card.
 */
export interface CardConfig {
  hideColumnFieldOnCard: boolean;
  hiddenFieldsOnCardSet: Set<string>;
  fieldsVisiblePerStageMap: Map<string, string[]>;
  htmlFieldsOnCardSet: Set<string>;
  hideLabelForFieldsOnCardSet: Set<string>;
  booleanFieldHighlights: BooleanFieldHighlightConfig[];
  fieldWidthsOnCardMap: Map<string, number>;
  lookupFieldsAsPersonaOnCardSet: Set<string>;
  lookupFieldsPersonaIconOnlyOnCardSet: Set<string>;
  showEmailAndPhoneAsLinks: boolean;
  ellipsisFieldsOnCardSet: Set<string>;
  lineBreakFieldsOnCardSet: Set<string>;
  fieldMaxHeightOnCardMap: Map<string, number>;
  fieldDisplayNamesOnCardMap: Map<string, string>;
}

/** Empty default configuration (no special handling for any field). */
export const emptyCardConfig: CardConfig = {
  hideColumnFieldOnCard: false,
  hiddenFieldsOnCardSet: new Set(),
  fieldsVisiblePerStageMap: new Map(),
  htmlFieldsOnCardSet: new Set(),
  hideLabelForFieldsOnCardSet: new Set(),
  booleanFieldHighlights: [],
  fieldWidthsOnCardMap: new Map(),
  lookupFieldsAsPersonaOnCardSet: new Set(),
  lookupFieldsPersonaIconOnlyOnCardSet: new Set(),
  showEmailAndPhoneAsLinks: false,
  ellipsisFieldsOnCardSet: new Set(),
  lineBreakFieldsOnCardSet: new Set(),
  fieldMaxHeightOnCardMap: new Map(),
  fieldDisplayNamesOnCardMap: new Map(),
};

export const CardConfigContext = React.createContext<CardConfig>(emptyCardConfig);
