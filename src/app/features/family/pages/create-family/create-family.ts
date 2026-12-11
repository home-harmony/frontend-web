import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, maxLength, submit, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { HlmInput } from '@spartan-ng/helm/input';
import { AuthService } from '../../../../core/auth/services/auth';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { CurrencyCombobox } from '../../../../shared/components/currency-combobox/currency-combobox';
import { TopControls } from '../../../../shared/components/top-controls/top-controls';
import { FieldError } from '../../../../shared/directives/field-error';
import { showFieldError } from '../../../../shared/utils/form-field';
import { FamilyApi } from '../../services/family-api';

@Component({
  selector: 'app-create-family',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyCombobox,
    FieldError,
    FormField,
    HlmButton,
    HlmCardImports,
    HlmInput,
    TopControls,
    TranslatePipe,
  ],
  templateUrl: './create-family.html',
  styleUrl: './create-family.css',
})
export class CreateFamily {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly familyApi = inject(FamilyApi);
  private readonly workspaceStore = inject(WorkspaceStore);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly apiError = signal<string | null>(null);

  private readonly model = signal({
    name: '',
    homeCurrency: 'MDL',
    ownerDisplayName: this.auth.user()?.name ?? '',
  });

  protected readonly familyForm = form(this.model, (p) => {
    maxLength(p.name, 100);
    maxLength(p.ownerDisplayName, 80);
    validate(p.name, ({ value }) => (value().trim() ? undefined : { kind: 'required' }));
    validate(p.ownerDisplayName, ({ value }) =>
      value().trim() ? undefined : { kind: 'required' },
    );
  });

  protected readonly submitting = computed(() => this.familyForm().submitting());

  protected goBack(): void {
    const target = this.workspaceStore.families().length > 0 ? '/workspace' : '/onboarding';
    void this.router.navigate([target]);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.apiError.set(null);
    await submit(this.familyForm, async () => {
      try {
        const { name, homeCurrency, ownerDisplayName } = this.model();
        const trimmedOwner = ownerDisplayName.trim();
        const created = await this.familyApi.createFamily({
          name: name.trim(),
          home_currency: homeCurrency.trim().toUpperCase(),
          owner_display_name: trimmedOwner,
        });
        this.workspaceStore.registerCreatedFamily(created, trimmedOwner, created.owner_member_id);
        await this.router.navigate(['/workspace']);
      } catch (err: unknown) {
        this.apiError.set(
          err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
        );
      }
      return undefined;
    });
  }
}
