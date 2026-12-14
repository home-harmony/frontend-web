import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { type FieldTree, form, FormField, maxLength, submit, validate } from '@angular/forms/signals';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import { FamilyDeletedCard } from '../../../../shared/components/family-deleted-card/family-deleted-card';
import { FieldError } from '../../../../shared/directives/field-error';
import { FamilyEviction } from '../../../../shared/stores/family-eviction';
import { showFieldError } from '../../../../shared/utils/form-field';
import type { FamilyResponse } from '../../models/family-dto';
import { FamilyApi } from '../../services/family-api';

interface SettingsModel {
  name: string;
  homeCurrency: string;
}

@Component({
  selector: 'app-family-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyCombobox,
    FamilyDeletedCard,
    FieldError,
    FormField,
    HlmButton,
    HlmCardImports,
    HlmInput,
    TranslatePipe,
  ],
  templateUrl: './family-settings.html',
  styleUrl: './family-settings.css',
})
export class FamilySettings {
  private readonly api = inject(FamilyApi);
  private readonly workspaceStore = inject(WorkspaceStore);

  protected readonly showError = showFieldError;
  protected readonly savedBanner = signal(false);
  private readonly saveError = signal<string | null>(null);

  /** Holds requests back while the 410 recovery card is shown. */
  protected readonly eviction = new FamilyEviction();

  private readonly loadKey = computed(() => {
    const familyId = this.workspaceStore.activeFamilyId();
    this.workspaceStore.switchVersion();
    return familyId && !this.eviction.code() ? familyId : undefined;
  });

  private readonly familyResource = httpResource<FamilyResponse>(() => {
    const familyId = this.loadKey();
    return familyId ? this.api.familyRequest(familyId) : undefined;
  });

  protected readonly loadedFamily = computed(() =>
    this.familyResource.hasValue() ? this.familyResource.value() : null,
  );
  protected readonly loading = this.familyResource.isLoading;
  private readonly loadError = this.eviction.errorMessage(this.familyResource.error);
  protected readonly errorMessage = computed(() => this.saveError() ?? this.loadError());

  protected readonly isOwner = computed(() => this.workspaceStore.activeRole() === 'owner');

  private readonly model = signal<SettingsModel>({ name: '', homeCurrency: 'MDL' });
  protected readonly settingsForm: FieldTree<SettingsModel> = form(this.model, (p) => {
    maxLength(p.name, 100);
    validate(p.name, ({ value }) => (value().trim() ? undefined : { kind: 'required' }));
  });

  protected readonly saving = computed(() => this.settingsForm().submitting());

  protected readonly isDirty = computed(() => {
    const loaded = this.loadedFamily();
    const { name, homeCurrency } = this.model();
    return (
      loaded !== null &&
      (name.trim() !== loaded.name || homeCurrency.trim().toUpperCase() !== loaded.home_currency)
    );
  });

  protected readonly canSubmit = computed(
    () => !this.saving() && this.isDirty() && this.model().name.trim().length > 0,
  );

  constructor() {
    this.eviction.watch(this.familyResource.error);
    effect(() => {
      this.loadKey();
      untracked(() => {
        this.savedBanner.set(false);
        this.saveError.set(null);
      });
    });
    // The form follows the loaded (or just saved) profile, which also feeds the switcher.
    effect(() => {
      const loaded = this.loadedFamily();
      if (loaded) {
        untracked(() => {
          this.resetForm();
          this.workspaceStore.applyFamilyProfileUpdate(loaded);
        });
      }
    });
  }

  protected resetForm(): void {
    const loaded = this.loadedFamily();
    if (!loaded) {
      return;
    }
    this.settingsForm().reset({ name: loaded.name, homeCurrency: loaded.home_currency });
    this.saveError.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.savedBanner.set(false);
    this.saveError.set(null);

    const familyId = this.workspaceStore.activeFamilyId();
    if (!familyId || !this.isOwner()) {
      return;
    }
    await submit(this.settingsForm, async () => {
      try {
        const { name, homeCurrency } = this.model();
        const updated = await this.api.updateFamily(familyId, {
          name: name.trim(),
          home_currency: homeCurrency.trim().toUpperCase(),
        });
        this.familyResource.set(updated);
        this.savedBanner.set(true);
      } catch (err: unknown) {
        if (!this.eviction.handle(err, familyId)) {
          this.saveError.set(this.eviction.localize(err));
        }
      }
      return undefined;
    });
  }
}
