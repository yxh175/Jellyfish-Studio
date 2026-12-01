/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ApiResponse_ComfyBatchRead_ } from '../models/ApiResponse_ComfyBatchRead_';
import type { ApiResponse_ComfyPlanRead_ } from '../models/ApiResponse_ComfyPlanRead_';
import type { ApiResponse_ComfyProductionRead_ } from '../models/ApiResponse_ComfyProductionRead_';
import type { ApiResponse_ComfyRunAccepted_ } from '../models/ApiResponse_ComfyRunAccepted_';
import type { ApiResponse_ComfyShotRead_ } from '../models/ApiResponse_ComfyShotRead_';
import type { ApiResponse_ComfyWorkflowRead_ } from '../models/ApiResponse_ComfyWorkflowRead_';
import type { ApiResponse_list_ComfyQueueItem__ } from '../models/ApiResponse_list_ComfyQueueItem__';
import type { ApiResponse_list_ComfyRunRead__ } from '../models/ApiResponse_list_ComfyRunRead__';
import type { ComfyAssetsUpdate } from '../models/ComfyAssetsUpdate';
import type { ComfyBatchSubmit } from '../models/ComfyBatchSubmit';
import type { ComfyCompletionUpdate } from '../models/ComfyCompletionUpdate';
import type { ComfyPlanSelect } from '../models/ComfyPlanSelect';
import type { ComfyQuickShotCreate } from '../models/ComfyQuickShotCreate';
import type { ComfyRunSubmit } from '../models/ComfyRunSubmit';
import type { ComfyShotCreate } from '../models/ComfyShotCreate';
import type { ComfyShotOrder } from '../models/ComfyShotOrder';
import type { ComfyShotSave } from '../models/ComfyShotSave';
import type { ComfyWorkflowSave } from '../models/ComfyWorkflowSave';
import type { CancelablePromise } from '../core/CancelablePromise';
import { OpenAPI } from '../core/OpenAPI';
import { request as __request } from '../core/request';
export class StudioComfyService {
    /**
     * Plan Read
     * @returns ApiResponse_ComfyPlanRead_ Successful Response
     * @throws ApiError
     */
    public static comfyPlanRead({
        projectId,
        chapterId,
        sequenceId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
    }): CancelablePromise<ApiResponse_ComfyPlanRead_> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/plan',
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
     * Plan Select
     * @returns ApiResponse_ComfyPlanRead_ Successful Response
     * @throws ApiError
     */
    public static comfyPlanSelect({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyPlanSelect,
    }): CancelablePromise<ApiResponse_ComfyPlanRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/plan',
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
     * Add Shot
     * @returns ApiResponse_ComfyPlanRead_ Successful Response
     * @throws ApiError
     */
    public static comfyPlanAddShot({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyShotCreate,
    }): CancelablePromise<ApiResponse_ComfyPlanRead_> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/plan/shots',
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
     * Order
     * @returns ApiResponse_ComfyPlanRead_ Successful Response
     * @throws ApiError
     */
    public static comfyPlanShotOrder({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyShotOrder,
    }): CancelablePromise<ApiResponse_ComfyPlanRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/plan/order',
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
     * Quick Add Shot
     * @returns ApiResponse_ComfyPlanRead_ Successful Response
     * @throws ApiError
     */
    public static comfyPlanQuickAddShot({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyQuickShotCreate,
    }): CancelablePromise<ApiResponse_ComfyPlanRead_> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/plan/quick-shots',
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
     * Read
     * @returns ApiResponse_ComfyShotRead_ Successful Response
     * @throws ApiError
     */
    public static comfyShotRead({
        projectId,
        chapterId,
        sequenceId,
        shotId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
    }): CancelablePromise<ApiResponse_ComfyShotRead_> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Save
     * @returns ApiResponse_ComfyShotRead_ Successful Response
     * @throws ApiError
     */
    public static comfyShotSave({
        projectId,
        chapterId,
        sequenceId,
        shotId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
        requestBody: ComfyShotSave,
    }): CancelablePromise<ApiResponse_ComfyShotRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Production
     * @returns ApiResponse_ComfyProductionRead_ Successful Response
     * @throws ApiError
     */
    public static comfyShotProduction({
        projectId,
        chapterId,
        sequenceId,
        shotId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
    }): CancelablePromise<ApiResponse_ComfyProductionRead_> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}/production',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Completion
     * @returns ApiResponse_ComfyProductionRead_ Successful Response
     * @throws ApiError
     */
    public static comfyShotCompletion({
        projectId,
        chapterId,
        sequenceId,
        shotId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
        requestBody: ComfyCompletionUpdate,
    }): CancelablePromise<ApiResponse_ComfyProductionRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}/production',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Run
     * @returns ApiResponse_ComfyRunAccepted_ Successful Response
     * @throws ApiError
     */
    public static comfyShotRun({
        projectId,
        chapterId,
        sequenceId,
        shotId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
        requestBody: ComfyRunSubmit,
    }): CancelablePromise<ApiResponse_ComfyRunAccepted_> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}/runs',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Runs
     * @returns ApiResponse_list_ComfyRunRead__ Successful Response
     * @throws ApiError
     */
    public static comfyShotRuns({
        projectId,
        chapterId,
        sequenceId,
        shotId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        shotId: string,
    }): CancelablePromise<ApiResponse_list_ComfyRunRead__> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/shots/{shot_id}/runs',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
                'sequence_id': sequenceId,
                'shot_id': shotId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Production Read
     * @returns ApiResponse_ComfyProductionRead_ Successful Response
     * @throws ApiError
     */
    public static comfySceneProduction({
        projectId,
        chapterId,
        sequenceId,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
    }): CancelablePromise<ApiResponse_ComfyProductionRead_> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/production',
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
     * Completion
     * @returns ApiResponse_ComfyProductionRead_ Successful Response
     * @throws ApiError
     */
    public static comfySceneCompletion({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyCompletionUpdate,
    }): CancelablePromise<ApiResponse_ComfyProductionRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/production',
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
     * Assets
     * @returns ApiResponse_ComfyProductionRead_ Successful Response
     * @throws ApiError
     */
    public static comfySceneAssets({
        projectId,
        chapterId,
        sequenceId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        sequenceId: string,
        requestBody: ComfyAssetsUpdate,
    }): CancelablePromise<ApiResponse_ComfyProductionRead_> {
        return __request(OpenAPI, {
            method: 'PUT',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/sequences/{sequence_id}/comfy/assets',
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
    /**
     * Queue Read
     * @returns ApiResponse_list_ComfyQueueItem__ Successful Response
     * @throws ApiError
     */
    public static comfyChapterQueue({
        projectId,
        chapterId,
    }: {
        projectId: string,
        chapterId: string,
    }): CancelablePromise<ApiResponse_list_ComfyQueueItem__> {
        return __request(OpenAPI, {
            method: 'GET',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/comfy/queue',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
            },
            errors: {
                422: `Validation Error`,
            },
        });
    }
    /**
     * Queue Submit
     * @returns ApiResponse_ComfyBatchRead_ Successful Response
     * @throws ApiError
     */
    public static comfyChapterBatch({
        projectId,
        chapterId,
        requestBody,
    }: {
        projectId: string,
        chapterId: string,
        requestBody: ComfyBatchSubmit,
    }): CancelablePromise<ApiResponse_ComfyBatchRead_> {
        return __request(OpenAPI, {
            method: 'POST',
            url: '/api/v1/studio/projects/{project_id}/directing/chapters/{chapter_id}/comfy/queue',
            path: {
                'project_id': projectId,
                'chapter_id': chapterId,
            },
            body: requestBody,
            mediaType: 'application/json',
            errors: {
                422: `Validation Error`,
            },
        });
    }
}
