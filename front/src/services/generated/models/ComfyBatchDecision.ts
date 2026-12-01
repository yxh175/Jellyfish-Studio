/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type ComfyBatchDecision = {
    sequence_id: string;
    shot_id?: (string | null);
    decision: 'queued' | 'completed' | 'active' | 'not_ready' | 'changed';
    task_id?: (string | null);
    detail?: string;
};
