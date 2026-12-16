import { HttpClient, type HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG } from '../../../core/config/models/app-config';
import {
  type CreateGoalRequest,
  type GoalContributionPage,
  type GoalContributionResponse,
  type GoalResponse,
  parseGoalContributionPage,
  parseGoalContributionResponse,
  parseGoalResponse,
  type RecordContributionRequest,
  type UpdateGoalRequest,
} from '../models/goals-dto';

const CONTRIBUTIONS_PAGE_LIMIT = 25;

/**
 * `planning_service` client (api-design.md §2.8). Reads are `HttpResourceRequest` builders for
 * `httpResource()`, writes return `Promise` of parsed responses (ADR-0024, ADR-0025).
 */
@Injectable({ providedIn: 'root' })
export class GoalsApi {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  // ─── Reads ─────────────────────────────────────────────────────────────────

  listRequest(): HttpResourceRequest {
    return { url: `${this.baseUrl}/goals` };
  }

  getRequest(id: string): HttpResourceRequest {
    return { url: `${this.baseUrl}/goals/${id}` };
  }

  contributionsRequest(id: string, limit = CONTRIBUTIONS_PAGE_LIMIT): HttpResourceRequest {
    return {
      url: `${this.baseUrl}/goals/${id}/contributions`,
      params: { limit: String(limit) },
    };
  }

  async listContributionsPage(
    id: string,
    cursor: string,
    limit = CONTRIBUTIONS_PAGE_LIMIT,
  ): Promise<GoalContributionPage> {
    const raw = await firstValueFrom(
      this.http.get<unknown>(`${this.baseUrl}/goals/${id}/contributions`, {
        params: { limit: String(limit), cursor },
      }),
    );
    return parseGoalContributionPage(raw);
  }

  // ─── Mutations ─────────────────────────────────────────────────────────────

  async create(request: CreateGoalRequest): Promise<GoalResponse> {
    const raw = await firstValueFrom(this.http.post<unknown>(`${this.baseUrl}/goals`, request));
    return parseGoalResponse(raw);
  }

  async update(id: string, request: UpdateGoalRequest): Promise<GoalResponse> {
    const raw = await firstValueFrom(
      this.http.put<unknown>(`${this.baseUrl}/goals/${id}`, request),
    );
    return parseGoalResponse(raw);
  }

  delete(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.baseUrl}/goals/${id}`));
  }

  async recordContribution(
    id: string,
    request: RecordContributionRequest,
  ): Promise<GoalContributionResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(`${this.baseUrl}/goals/${id}/contributions`, request),
    );
    return parseGoalContributionResponse(raw);
  }

  async reverseContribution(
    id: string,
    contributionId: string,
  ): Promise<GoalContributionResponse> {
    const raw = await firstValueFrom(
      this.http.post<unknown>(
        `${this.baseUrl}/goals/${id}/contributions/${contributionId}/reverse`,
        null,
      ),
    );
    return parseGoalContributionResponse(raw);
  }
}
