/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyBinding } from './ComfyBinding';
import type { ComfyParameterBinding } from './ComfyParameterBinding';
export type ComfyShotSave = {
    expected_revision: number;
    name: string;
    editor_url?: string;
    notes?: string;
    workflow: Record<string, any>;
    prompt: Record<string, any>;
    bindings?: Array<ComfyBinding>;
    source_token: string;
    sync_mode?: 'pending' | 'synced' | 'override';
    parameter_bindings?: Array<ComfyParameterBinding>;
};
