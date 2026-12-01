/* generated using openapi-typescript-codegen -- do not edit */
/* istanbul ignore file */
/* tslint:disable */
/* eslint-disable */
import type { ComfyShotRead } from './ComfyShotRead';
export type ApiResponse_ComfyShotRead_ = {
    /**
     * 与 HTTP 状态码一致
     */
    code?: number;
    /**
     * 提示信息
     */
    message?: string;
    /**
     * 实际数据
     */
    data?: (ComfyShotRead | null);
    /**
     * 附加元信息
     */
    meta?: (Record<string, any> | null);
};
