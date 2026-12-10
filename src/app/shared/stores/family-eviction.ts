import { computed, effect, inject, type Signal, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { WorkspaceStore } from '../../core/context/stores/workspace';
import { ApiHttpError } from '../../core/http/models/api-http-error';
import { I18nService } from '../../core/i18n/services/i18n';
import { isFamilyEvictionError } from '../utils/family-eviction';

/**
 * Per-page `410 FAMILY_DELETED` / `USER_NOT_IN_FAMILY` handling (rules §4).
 *
 * On an eviction error the active family is evicted from the `WorkspaceStore` and `code()` is set, so
 * the page shows `<app-family-deleted-card>` and its resource keys (which read `code()`) stop
 * loading until the user calls `recover()`. Create it in an injection context (a field initializer).
 */
export class FamilyEviction {
  private readonly store = inject(WorkspaceStore);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  private readonly evictedCode = signal<string | null>(null);
  private readonly remaining = signal(false);

  /** Eviction error code while the recovery card is shown. */
  readonly code = this.evictedCode.asReadonly();
  /** Whether another workspace was left to switch to. */
  readonly hasRemaining = this.remaining.asReadonly();

  /** Evicts on every eviction error the given resource error signal reports. */
  watch(error: Signal<unknown>): void {
    effect(() => {
      const err = error();
      untracked(() => this.handle(err));
    });
  }

  /**
   * Evicts `familyId` (by default the active family, which is the one a resource error belongs to)
   * if `err` is an eviction error. Returns whether it was one.
   */
  handle(err: unknown, familyId = this.store.activeFamilyId()): boolean {
    if (!isFamilyEvictionError(err)) {
      return false;
    }
    if (this.evictedCode() === null) {
      const remainingId = familyId ? this.store.evictFamily(familyId) : null;
      this.remaining.set(remainingId !== null);
      this.evictedCode.set(err instanceof ApiHttpError ? err.code : 'FAMILY_DELETED');
    }
    return true;
  }

  /** Localized message for a non-eviction error, `null` otherwise (never the raw backend detail). */
  errorMessage(error: Signal<unknown>): Signal<string | null> {
    return computed(() => {
      const err = error();
      return err && !isFamilyEvictionError(err) ? this.localize(err) : null;
    });
  }

  localize(err: unknown): string {
    return err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
  }

  /** Leaves the recovery card; resource keys reading `code()` then load the remaining family. */
  recover(): void {
    this.evictedCode.set(null);
  }

  goToOnboarding(): void {
    void this.router.navigate(['/onboarding']);
  }
}
