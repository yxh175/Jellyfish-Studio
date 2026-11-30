/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ApiResponse_ComfyRunAccepted_ } from '../models/ApiResponse_ComfyRunAccepted_';
import type { ApiResponse_ComfyWorkflowRead_ } from '../models/ApiResponse_ComfyWorkflowRead_';
import type { ApiResponse_list_ComfyRunRead__ } from '../models/ApiResponse_list_ComfyRunRead__';
import type { ComfyRunSubmit } from '../models/ComfyRunSubmit';
import type { ComfyWorkflowSave } from '../models/ComfyWorkflowSave';
import type { CancelablePromise } from '../core/CancelablePromise';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
export class StudioComfyService {
    /**
     * Read
     * @returns ApiResponse_ComfyWorkflowRead_ Successful Response
     * @throws ApiError
     */
    public static comfySceneRead({
        projectId,
        chapterId,
        sequenceId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
    }): CancelablePromise<ApiResponse_ComfyWorkflowRead_> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Save
     * @returns ApiResponse_ComfyWorkflowRead_ Successful Response
     * @throws ApiError
     */
    public static comfySceneSave({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyWorkflowSave,
    }): CancelablePromise<ApiResponse_ComfyWorkflowRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Submit
     * @returns ApiResponse_ComfyRunAccepted_ Successful Response
     * @throws ApiError
     */
    public static comfySceneRun({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyRunSubmit,
    }): CancelablePromise<ApiResponse_ComfyRunAccepted_> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/runs',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * History
     * @returns ApiResponse_list_ComfyRunRead__ Successful Response
     * @throws ApiError
     */
    public static comfySceneRuns({
        projectId,
        chapterId,
        sequenceId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
    }): CancelablePromise<ApiResponse_list_ComfyRunRead__> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/runs',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
}
