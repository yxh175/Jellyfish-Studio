/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyBinding } from './ComfyBinding';
import type { ComfyProductionRead } from './ComfyProductionRead';
export type ComfyWorkflowRead = {
    sequence_id: string;
    revision?: number;
    name?: string;
    editor_url?: string;
    notes?: string;
    workflow?: (Record<string, any> | null);
    prompt?: (Record<string, any> | null);
    bindings?: Array<ComfyBinding>;
    source_excerpt?: string;
    source_changed?: boolean;
    editable?: boolean;
    production?: ComfyProductionRead;
};
