/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
export type ComfyQueueItem = {
    sequence_id: string;
    shot_id?: (string | null);
    shot_name?: (string | null);
    shot_position?: (number | null);
    source_token?: (string | null);
    title: string;
    position: number;
    revision: number;
    production_version: number;
    completed: boolean;
    readiness: 'ready' | 'unconfigured' | 'missing_image' | 'sync_required' | 'missing_canvas';
    active_task_id?: (string | null);
    task_status?: (string | null);
    task_stage?: (string | null);
    error?: (string | null);
};
