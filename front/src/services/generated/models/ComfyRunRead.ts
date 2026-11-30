/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyArtifact } from './ComfyArtifact';
export type ComfyRunRead = {
    task_id: string;
    name: string;
    revision: number;
    status: string;
    stage: string;
    progress?: (number | null);
    prompt_id?: (string | null);
    created_at: string;
    error?: (string | null);
    artifacts?: Array<ComfyArtifact>;
};
