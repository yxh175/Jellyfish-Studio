/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyBinding } from './ComfyBinding';
import type { ComfyParameterBinding } from './ComfyParameterBinding';
import type { ComfyProductionRead } from './ComfyProductionRead';
export type ComfyShotRead = {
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
    shot_id: string;
    card_id: string;
    canvas_id: string;
    source_token: string;
    duration_seconds?: (number | null);
    source_unresolved?: boolean;
    sync_mode?: 'pending' | 'synced' | 'override';
    parameter_bindings?: Array<ComfyParameterBinding>;
};
