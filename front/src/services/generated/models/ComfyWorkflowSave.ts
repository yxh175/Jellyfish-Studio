/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyBinding } from './ComfyBinding';
export type ComfyWorkflowSave = {
    expected_revision: number;
    name: string;
    editor_url?: string;
    notes?: string;
    workflow: Record<string, any>;
    prompt: Record<string, any>;
    bindings?: Array<ComfyBinding>;
};
