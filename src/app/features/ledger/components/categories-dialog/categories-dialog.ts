import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { firstValueFrom } from 'rxjs';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import type { TranslationKey } from '../../../../core/i18n/models/messages-en';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { CategoryKind } from '../../../../shared/models/financial';
import type { CategoryResponse } from '../../models/ledger-dto';
import { LedgerApi } from '../../services/ledger-api';

const CATEGORY_TABS: readonly CategoryKind[] = ['expense', 'income', 'transfer'] as const;

@Component({
  selector: 'app-categories-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadge, HlmButton, HlmCardImports, HlmInput, TranslatePipe],
  templateUrl: './categories-dialog.html',
  styleUrl: './categories-dialog.css',
})
export class CategoriesDialog {
  readonly categories = input.required<readonly CategoryResponse[]>();
  readonly canManage = input(false);
  readonly closed = output<void>();
  readonly changed = output<readonly CategoryResponse[]>();

  private readonly api = inject(LedgerApi);
  private readonly i18n = inject(I18nService);

  protected readonly tabs = CATEGORY_TABS;
  protected readonly activeTab = signal<CategoryKind>('expense');
  protected readonly workingCategories = signal<readonly CategoryResponse[]>([]);
  protected readonly newName = signal('');
  protected readonly editingId = signal<string | null>(null);
  protected readonly editingName = signal('');
  protected readonly busy = signal(false);
  protected readonly submittedAdd = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly visibleCategories = computed(() =>
    this.workingCategories().filter((c) => c.kind === this.activeTab() && c.deleted_at === null),
  );

  protected readonly newNameInvalid = computed(() => {
    const len = this.newName().trim().length;
    return len === 0 || len > 64;
  });

  constructor() {
    effect(() => {
      this.workingCategories.set(this.categories());
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.busy()) {
      this.closeDialog();
    }
  }

  protected onBackdropClose(): void {
    if (!this.busy()) {
      this.closeDialog();
    }
  }

  protected tabLabelKey(kind: CategoryKind): TranslationKey {
    switch (kind) {
      case 'expense':
        return 'categoriesDialog.tabExpense';
      case 'income':
        return 'categoriesDialog.tabIncome';
      case 'transfer':
        return 'categoriesDialog.tabTransfer';
    }
  }

  protected selectTab(kind: CategoryKind): void {
    this.activeTab.set(kind);
    this.editingId.set(null);
    this.submittedAdd.set(false);
    this.errorMessage.set(null);
  }

  protected onTextInput(targetSignal: { set(v: string): void }, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      targetSignal.set(target.value);
    }
  }

  protected startEdit(cat: CategoryResponse): void {
    if (cat.is_system || !this.canManage() || this.busy()) {
      return;
    }
    this.editingId.set(cat.id);
    this.editingName.set(cat.name);
    this.errorMessage.set(null);
  }

  protected async addCategory(event: Event): Promise<void> {
    event.preventDefault();
    this.submittedAdd.set(true);
    this.errorMessage.set(null);
    if (!this.canManage() || this.busy() || this.newNameInvalid()) {
      return;
    }

    this.busy.set(true);
    try {
      const created = await firstValueFrom(
        this.api.createCategory({
          name: this.newName().trim(),
          kind: this.activeTab(),
        }),
      );
      this.newName.set('');
      this.submittedAdd.set(false);
      this.commitList([...this.workingCategories(), created]);
    } catch (err: unknown) {
      this.setLocalizedError(err);
    } finally {
      this.busy.set(false);
    }
  }

  protected async saveEdit(category: CategoryResponse): Promise<void> {
    const trimmed = this.editingName().trim();
    if (!this.canManage() || this.busy() || trimmed.length === 0 || trimmed.length > 64) {
      return;
    }

    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      const updated = await firstValueFrom(
        this.api.updateCategory(category.id, {
          name: trimmed,
          icon: category.icon,
          color: category.color,
        }),
      );
      this.editingId.set(null);
      this.commitList(
        this.workingCategories().map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err: unknown) {
      this.setLocalizedError(err);
    } finally {
      this.busy.set(false);
    }
  }

  protected async deleteCategory(category: CategoryResponse): Promise<void> {
    if (category.is_system || !this.canManage() || this.busy()) {
      return;
    }

    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      await firstValueFrom(this.api.deleteCategory(category.id));
      this.commitList(this.workingCategories().filter((item) => item.id !== category.id));
    } catch (err: unknown) {
      this.setLocalizedError(err);
    } finally {
      this.busy.set(false);
    }
  }

  protected closeDialog(): void {
    this.closed.emit();
  }

  private commitList(next: readonly CategoryResponse[]): void {
    this.workingCategories.set(next);
    this.changed.emit(next);
  }

  private setLocalizedError(err: unknown): void {
    const message =
      err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err);
    this.errorMessage.set(message);
  }
}
