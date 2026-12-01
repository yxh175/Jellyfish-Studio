/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyProductionRead } from './ComfyProductionRead';
export type ComfyShotSummary = {
    id: string;
    card_id: string;
    name: string;
    position: number;
    source_text: string;
    duration_seconds?: (number | null);
    sync_mode?: 'pending' | 'synced' | 'override';
    production: ComfyProductionRead;
};
