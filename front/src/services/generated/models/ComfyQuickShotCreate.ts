/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
/**
 * Add a shot directly; initialize a manual plan atomically if none is adopted.
 */
export type ComfyQuickShotCreate = {
    request_id: string;
    expected_plan_version: number;
    expected_canvas_id?: (string | null);
    expected_canvas_revision?: (number | null);
    name: string;
    description?: string;
    duration_seconds?: (number | null);
};
