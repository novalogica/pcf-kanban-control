import { useMemo, useRef } from 'react';
import { IInputs } from '../generated/ManifestTypes';
import { isNullOrEmpty, orderStages, chunkArray } from '../lib/utils';
import { ViewEntity } from '../interfaces';
import { XrmService } from './service';

export type ConfigErrorReporter = (property: string, message: string) => void;
export type ClearConfigError = (property: string) => void;

/**
 * Record ids per In() filter in the BPF stage query. All ids (up to 2500) in
 * one URL would exceed the URL length limits, so the query runs in chunks.
 */
const BPF_STAGE_QUERY_CHUNK_SIZE = 100;
/** Stage queries in flight at once: all chunks in parallel (25 for 2500 records) invited HTTP 429 throttling. */
const BPF_STAGE_QUERY_CONCURRENCY = 4;

/** Runs fn over items with at most limit calls in flight; results keep the items' order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

export const useDataverse = (context: ComponentFramework.Context<IInputs>, onConfigError?: ConfigErrorReporter, clearConfigError?: ClearConfigError) => {
    const { parameters, webAPI } = context;
    const { dataset } = parameters;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a control instance is bound to one table
    const entityName = useMemo(() => parameters.dataset.getTargetEntityType(), [])

    // Cache for the STATIC option set/stringmap/statuscode metadata. It practically never
    // changes during a session, yet it used to be fetched from the server on every
    // handleColumnsChange (every dataset.columns reference change, among others after every
    // dataset.refresh()). Keyed on table + language + columns.
    // (Record stages are cached separately in recordStagesCacheRef.)
    const optionSetsCacheRef = useRef<{ key: string; value: any } | null>(null);
    // BPF stage definitions per entity: static during a session, like the option sets above.
    const stageDefinitionsCacheRef = useRef<{ key: string; value: any[] } | null>(null);
    // Current stage per record and process, so a refresh after one card's move re-reads only that card.
    const recordStagesCacheRef = useRef(new Map<string, { ids: Set<string>; stages: Map<string, string> }>());

    const xrmService = useMemo(() => {
        const service = XrmService.getInstance();
        service.setContext(context);
        return service;
    }, [context]);

    const updateRecord = async (record: any) => {
        return await webAPI.updateRecord(
            record.entityName,
            record.id,
            record.update
        )
    }

    const getBusinessProcessFlows = async (logicalName: string, records: string[], refreshOnly: string[] = []) => {
        try {
            const definitionsKey = `${logicalName}|${context.userSettings.languageId}`;
            const stages = stageDefinitionsCacheRef.current?.key === definitionsKey ? { entities: stageDefinitionsCacheRef.current.value } : await webAPI.retrieveMultipleRecords(
                "processstage",
                `?$select=stagename,processstageid,stagecategory,_processid_value&$filter=primaryentitytypecode eq '${logicalName}'&$expand=processid($select=name,uniquename,statecode,uidata)`
            )

            stageDefinitionsCacheRef.current = { key: definitionsKey, value: stages.entities };

            const filter = context.parameters.filteredBusinessProcessFlows?.raw ?? "";
            let filterOutBusinessProcess: string[] | undefined;
            if (!isNullOrEmpty(filter)) {
                try {
                    filterOutBusinessProcess = JSON.parse(filter);
                    clearConfigError?.("filteredBusinessProcessFlows");
                } catch (e) {
                    const msg = e instanceof Error ? e.message : String(e);
                    onConfigError?.("filteredBusinessProcessFlows", msg);
                }
            }

            const stepOrderConfigRaw = context.parameters.businessProcessFlowStepOrder?.raw ?? "";
            let stepOrderConfig: { id: string; order: number }[] | undefined;

            if (!isNullOrEmpty(stepOrderConfigRaw)) {
                try {
                    stepOrderConfig = JSON.parse(stepOrderConfigRaw);
                    clearConfigError?.("businessProcessFlowStepOrder");
                } catch (e) {
                    const msg = e instanceof Error ? e.message : String(e);
                    onConfigError?.("businessProcessFlowStepOrder", msg);
                }
            }

            const stagesReduced = stages.entities
                .filter((stage: any) => (!filterOutBusinessProcess || !filterOutBusinessProcess.includes(stage.processid.name)) && stage.processid.statecode == 1)
                .reduce((acc: any, stage: any) => {
                    let process = acc.find((p: any) => p.key === stage.processid.workflowid);
                    const processUiData = stage.processid.uidata ? JSON.parse(stage.processid.uidata) as BusinnessProcessFlowUIData : undefined;

                    let entities: BusinessProcessFlowEntity[] = [];

                    if (processUiData && processUiData.BusinessProcessFlowEntities && processUiData.BusinessProcessFlowEntities["$values"].length > 0) {
                        entities = processUiData.BusinessProcessFlowEntities["$values"]
                            .filter((entity: BusinessProcessFlowEntity) => !entity.Relationships);
                    }

                    const orderedEntities = orderStages(entities);

                    const defaultOrder = orderedEntities.findIndex(e => e.Stage.StageDisplayName === stage.stagename);
                    const customOrder = stepOrderConfig?.find(config => config.id === stage.stagename)?.order;

                    const column = {
                        id: stage.stagename,
                        key: stage.processstageid,
                        label: stage.stagename,
                        title: stage.stagename,
                        order: customOrder ?? defaultOrder
                    };

                    if (!process) {
                        process = {
                            key: stage.processid.workflowid,
                            text: stage.processid.name,
                            uniqueName: stage.processid.uniquename || undefined,
                            type: 'BPF',
                            columns: [column]
                        };
                        acc.push(process);
                    } else {
                        process.columns.push(column);
                    }

                    return acc;
                }, []);

            stagesReduced.forEach((process: any) => {
                const uniqueColumns = new Map();
                process.columns = process.columns.filter((column: any) => {
                    if (!uniqueColumns.has(column.id)) {
                        uniqueColumns.set(column.id, true);
                        return true;
                    }
                    return false;
                });
            });

            await Promise.all(stagesReduced.map(async (process: any) => {
                if (process != undefined) {
                    process.columns = process.columns.sort((a: any, b: any) => a.order - b.order)
                    process.records = await getRecordStages(logicalName, process.uniqueName, records, refreshOnly)
                }
            }))

            clearConfigError?.("businessProcessFlows");
            return stagesReduced;
        } catch (e) {
            // a failed load used to drop the BPF views without a word
            onConfigError?.("businessProcessFlows", e instanceof Error ? e.message : String(e));
            return [];
        }
    }

    const getRecordStages = async (entityName: string, processName: string | undefined, records: string[], refreshOnly: string[]) => {
        if (!processName) return [];
        const cached = recordStagesCacheRef.current.get(processName);
        if (cached && refreshOnly.length > 0 && records.every((id) => cached.ids.has(id))) {
            const fresh = await getRecordCurrentStage(entityName, processName, refreshOnly);
            refreshOnly.forEach((id) => cached.stages.delete(id));
            fresh.forEach((r: any) => cached.stages.set(r.id, r.stageName));
        } else {
            const all = await getRecordCurrentStage(entityName, processName, records);
            recordStagesCacheRef.current.set(processName, { ids: new Set(records), stages: new Map(all.map((r: any) => [r.id, r.stageName])) });
        }
        const stages = recordStagesCacheRef.current.get(processName)!.stages;
        return records.filter((id) => stages.has(id)).map((id) => ({ id, stageName: stages.get(id) }));
    }

    const getRecordCurrentStage = async (entityName: string, logicalName: string | undefined, records: string[]): Promise<ComponentFramework.WebApi.Entity[]> => {
        if (!logicalName)
            return [];

        const process = logicalName.includes("_") ? `_bpf_${entityName}id_value` : `${entityName}id_value`;

        const property = logicalName.includes("_") ? `bpf_${entityName}id` : `${entityName}id`;

        // Query in chunks, so the In() filter URL does not get too long with many records.
        const chunks = chunkArray(records, BPF_STAGE_QUERY_CHUNK_SIZE);
        const perChunk = await mapLimit(chunks, BPF_STAGE_QUERY_CONCURRENCY, async (chunk) => {
                const filter = `(Microsoft.Dynamics.CRM.In(PropertyName='${property}',PropertyValues=[${chunk.map(id => `'${id}'`).join(',')}]))`
                const stages = await webAPI.retrieveMultipleRecords(
                    logicalName,
                    `?$select=_activestageid_value,_processid_value,${process}&$filter=${filter}&$expand=activestageid($select=stagename)`
                );
                return stages.entities.map((item: any) => ({
                    id: item[process],
                    stageName: item.activestageid.stagename
                }));
            });

        return perChunk.flat();
    }

    const retrieveStatusMetadata = async (logicalName: string): Promise<any> => {
        const entity = logicalName ?? entityName
        const options = await xrmService.fetch(`api/data/v9.2/EntityDefinitions(LogicalName='${entity}')/Attributes(LogicalName='statuscode')/Microsoft.Dynamics.CRM.StatusAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options,MetadataId)`);
        return (options as any).OptionSet?.Options;
    }

    const getOptionSets = async (activeView: ViewEntity | undefined) => {
        try {
            const datasetColumns = dataset.columns.filter(col => col.dataType == "OptionSet");
            const entityLogicalName = activeView?.entity ?? entityName

            if (isNullOrEmpty(datasetColumns) || datasetColumns.length <= 0) {
                return [];
            }

            const cacheKey = `${entityLogicalName}|${context.userSettings.languageId}|${datasetColumns.map((c) => c.name).sort().join(',')}`;
            if (optionSetsCacheRef.current && optionSetsCacheRef.current.key === cacheKey) {
                return optionSetsCacheRef.current.value;
            }

            const filter = datasetColumns.map((column) => `attributename eq '${column.name}'`).join(' or ');

            const columnOptions = await webAPI.retrieveMultipleRecords(
                "stringmap",
                `?$filter=(objecttypecode eq '${entityLogicalName}' and (${filter}))`
            );

            const userLang = context.userSettings.languageId;

            const columns = datasetColumns.map((column) => {
                const columnEntries = columnOptions.entities.filter(
                    (option: any) => option.attributename == column.name
                );

                // Per option value (attributevalue) prefer the label in the user's
                // language. Without a translation, fall back to another maintained
                // language entry, so the column still exists
                // (otherwise cards with this value would disappear entirely).
                const optionByValue = new Map<string, any>();
                for (const opt of columnEntries) {
                    const value = String(opt.attributevalue);
                    const current = optionByValue.get(value);
                    if (current == null) {
                        optionByValue.set(value, opt);
                    } else if (opt.langid == userLang && current.langid != userLang) {
                        optionByValue.set(value, opt);
                    }
                }

                const options = Array.from(optionByValue.values()).map((option: any) => ({
                    key: option.attributevalue,
                    id: option.attributevalue,
                    label: option.value,
                    title: option.value,
                    order: option.displayorder
                }));

                return {
                    key: column.name,
                    text: column.displayName,
                    uniqueName: column.name,
                    dataType: column.dataType,
                    columns: [
                        ...options
                    ]
                }
            })

            const statusCodeColumn = columns.find((item) => item.key == 'statuscode');

            if (statusCodeColumn) {
                const statusCodeOptions = await retrieveStatusMetadata(activeView?.entity as string);
                const filteredStatusCodeOptions = statusCodeOptions.filter((option: any) => option.State == 0);

                statusCodeColumn.columns = statusCodeColumn.columns.filter((columnOption: any) =>
                    filteredStatusCodeOptions.some((filteredOption: any) => filteredOption.Value === columnOption.key)
                );
            }

            const sortedColumns = columns.map(item => ({
                ...item,
                columns: item.columns.sort((a: any, b: any) => a.order - b.order)
            }));

            optionSetsCacheRef.current = { key: cacheKey, value: sortedColumns };
            return sortedColumns;
        } catch (e) {
            console.log(e)
        }
    }

    return {
        updateRecord,
        getBusinessProcessFlows,
        getOptionSets,
        getRecordCurrentStage
    }
}