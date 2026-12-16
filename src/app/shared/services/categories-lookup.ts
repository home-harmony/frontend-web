import type { HttpResourceRequest } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { APP_CONFIG } from '../../core/config/models/app-config';
import type { CategoryKind } from '../models/financial';

export interface CategoryLookupOptions {
  readonly kind?: CategoryKind;
  readonly includeDeleted?: boolean;
}

@Injectable({ providedIn: 'root' })
export class CategoriesLookup {
  private readonly baseUrl = inject(APP_CONFIG).apiUrl.replace(/\/+$/, '');

  /** Request for `httpResource(…, { parse: parseListCategoryLookupResponse })`. */
  listRequest(options: CategoryLookupOptions = {}): HttpResourceRequest {
    const params: Record<string, string> = {};
    if (options.kind) {
      params['kind'] = options.kind;
    }
    if (options.includeDeleted) {
      params['include_deleted'] = 'true';
    }
    return { url: `${this.baseUrl}/categories`, params };
  }
}
