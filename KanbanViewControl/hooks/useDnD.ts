import { CardInfo, ColumnItem, CardItem } from "../interfaces";
import { useDataverse } from "./useDataverse";
import { DropResult } from "@hello-pangea/dnd";
import { BoardContext } from "../context/board-context";
import { useContext } from "react";
import toast from "react-hot-toast";
import { moveCard } from "../lib/card-drag";
import { getStrings } from "../lib/strings";

export type ColumnId = ColumnItem[][number]["id"];

export interface CardMoveValidationArgs {
  recordId: string;
  entityName: string;
  logicalName: string;
  fieldName: string;
  newValue: unknown;
  sourceColumnId: ColumnId | null;
  sourceColumnTitle: string | null;
  destinationColumnId: ColumnId | null;
  destinationColumnTitle: string | null;
  card: CardItem | undefined;
}

export const useDnD = (columns: ColumnItem[]) => {
  const {
    context,
    locale,
    activeView,
    setColumns,
    openFormWithLoading,
    markStageRefresh,
    cardMoveValidationFunctionName,
  } = useContext(BoardContext);
  const strings = getStrings(locale);
  const { updateRecord } = useDataverse(context);

  const resolveValidationFunction = (): { fn: (args: CardMoveValidationArgs) => unknown; owner: unknown } | undefined => {
    if (!cardMoveValidationFunctionName) return undefined;
    const path = cardMoveValidationFunctionName.split(".").map((p) => p.trim()).filter(Boolean);
    if (path.length === 0) return undefined;
    let current: any = (window as any);
    for (const part of path) {
      if (current == null) return undefined;
      current = current[part];
    }
    if (typeof current !== "function") return undefined;
    const fn = current as (args: CardMoveValidationArgs) => unknown;
    if (path.length === 1) {
      return { fn, owner: undefined };
    }
    let owner: any = (window as any);
    for (let i = 0; i < path.length - 1; i++) {
      if (owner == null) return { fn, owner: undefined };
      owner = owner[path[i]];
    }
    return { fn, owner };
  };

  const runCardMoveValidator = async (
    args: CardMoveValidationArgs
  ): Promise<{ allow: boolean; message?: string }> => {
    const resolved = resolveValidationFunction();
    if (!resolved) {
      if (cardMoveValidationFunctionName) {
        return {
          allow: false,
          message: strings.toastValidationFunctionNotFound,
        };
      }
      return { allow: true };
    }

    const { fn, owner } = resolved;
    try {
      const result = owner != null ? fn.call(owner, args) : fn(args);
      const awaited = result && typeof (result as Promise<unknown>).then === "function"
        ? await (result as Promise<unknown>)
        : result;

      if (awaited == null) {
        return { allow: true };
      }

      if (typeof awaited === "boolean") {
        return { allow: awaited };
      }

      if (typeof awaited === "object" && "allow" in (awaited as any)) {
        const allow = Boolean((awaited as any).allow);
        const message =
          typeof (awaited as any).message === "string" ? (awaited as any).message : undefined;
        return { allow, message };
      }

      return { allow: Boolean(awaited) };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return {
        allow: false,
        message,
      };
    }
  };

  const onDragEnd = async (result: DropResult, record: any): Promise<{ shouldRefresh: boolean }> => {
    if (result.destination == null) {
      return { shouldRefresh: false };
    }

    if(activeView?.type === "BPF"){
      // BPF: the stage is changed in the form (no optimistic move). The single
      // reload is done by the caller (Board) through shouldRefresh -> no double
      // dataset.refresh().
      try {
        await openFormWithLoading(record.entityName, record.id)
        markStageRefresh(record.id);
      } catch (e: any) {
        toast.error(e.message);
      }
      return { shouldRefresh: true };
    }

    const itemId = result.draggableId;
    const sourceColumn = columns.find(c => c.id == result.source.droppableId);
    const destinationColumn = columns.find(c => c.id == result.destination?.droppableId);
    const sourceCard = sourceColumn?.cards?.find(i => i.id === itemId);

    // SYNCHRONOUS and first: the optimistic move, so @hello-pangea/dnd lets the
    // card snap into its target position. If the state update came only after an
    // await (validation/save), the library would visibly animate the card back.
    const movedCards = moveCard(columns, sourceCard, result);
    setColumns(movedCards ?? []);

    // Move within the same column: reorder only, no save, no reload.
    if (sourceColumn?.id === destinationColumn?.id) {
      return { shouldRefresh: false };
    }

    const updateFieldName = Object.keys(record.update ?? {})[0];
    const newValue = updateFieldName ? record.update[updateFieldName] : undefined;

    // Optional validation AFTER the optimistic move; roll back when it is rejected.
    const validation = await runCardMoveValidator({
      recordId: record.id,
      entityName: record.entityName,
      logicalName: record.logicalName,
      fieldName: updateFieldName,
      newValue,
      sourceColumnId: (sourceColumn?.id ?? null) as ColumnId | null,
      sourceColumnTitle: sourceColumn?.title ?? null,
      destinationColumnId: (destinationColumn?.id ?? null) as ColumnId | null,
      destinationColumnTitle: destinationColumn?.title ?? null,
      card: sourceCard,
    });

    if (!validation.allow) {
      if (validation.message) {
        toast.error(validation.message);
      }
      setColumns(columns); // Roll back to the starting state
      return { shouldRefresh: false };
    }

    const columnName = record.columnName ?? strings.toastUnallocated;
    const response = await toast.promise(
      updateRecord(record),
      {
        loading: strings.toastSaving,
        success: strings.toastSuccessMoved(columnName),
        error: (e) => e.message,
      }
    );

    if (!response) {
      setColumns(columns); // Roll back: card back into its starting column
      return { shouldRefresh: false };
    }

    if (updateFieldName) {
      // Set the grouping field on the card to the new column value
      // (until dataset.refresh brings the server's truth).
      (sourceCard![updateFieldName] as CardInfo).value = destinationColumn?.title as string;
    }

    // Reload only after a column change that was actually saved (server truth /
    // possible plugin side effects). The optimistic move is already in place.
    return { shouldRefresh: true };
  };

  return { 
    onDragEnd,
  }
}