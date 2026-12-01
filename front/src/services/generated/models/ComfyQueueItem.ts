/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type ComfyQueueItem = {
    sequence_id: string;
    title: string;
    position: number;
    revision: number;
    production_version: number;
    completed: boolean;
    readiness: 'ready' | 'unconfigured' | 'missing_image';
    active_task_id?: (string | null);
    task_status?: (string | null);
    task_stage?: (string | null);
    error?: (string | null);
};
