/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfySceneAssetRead } from './ComfySceneAssetRead';
export type ComfyProductionRead = {
    version?: number;
    workflow_revision?: number;
    completed?: boolean;
    completed_at?: (string | null);
    completed_task_id?: (string | null);
    active_task_id?: (string | null);
    active_task_status?: (string | null);
    assets?: Array<ComfySceneAssetRead>;
};
