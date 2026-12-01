/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type ComfyBatchDecision = {
    sequence_id: string;
    decision: 'queued' | 'completed' | 'active' | 'not_ready' | 'changed';
    task_id?: (string | null);
    detail?: string;
};
