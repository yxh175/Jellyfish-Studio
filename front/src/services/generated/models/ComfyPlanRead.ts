/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyCanvasChoice } from './ComfyCanvasChoice';
import type { ComfyShotSummary } from './ComfyShotSummary';
export type ComfyPlanRead = {
    version?: number;
    canvas_id?: (string | null);
    canvas_revision?: (number | null);
    available?: boolean;
    editable?: boolean;
    canvases?: Array<ComfyCanvasChoice>;
    shots?: Array<ComfyShotSummary>;
    completed?: number;
};
