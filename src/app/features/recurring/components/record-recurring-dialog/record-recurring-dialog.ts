import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { form, FormField, submit, validate } from '@angular/forms/signals';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmInput } from '@spartan-ng/helm/input';
import { ApiHttpError } from '../../../../core/http/models/api-http-error';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';
import { I18nService } from '../../../../core/i18n/services/i18n';
import { DialogShell } from '../../../../shared/components/dialog-shell/dialog-shell';
import { FieldError } from '../../../../shared/directives/field-error';
import { showFieldError } from '../../../../shared/utils/form-field';
import type {
  RecurringPaymentRecordResponse,
  RecurringPaymentResponse,
} from '../../models/recurring-dto';
import { RecurringApi } from '../../services/recurring-api';
import {
  ISO_DATE_PATTERN,
  isValidPositiveDecimal,
  newIdempotencyKey,
  todayUtcIsoDate,
} from '../../utils/recurring-policy';

interface RecordFormModel {
  actualAmount: string;
  paidDate: string;
}

const STALE_CODES: ReadonlySet<string> = new Set([
  'RECURRING_PAYMENT_NOT_FOUND',
  'RECURRING_PAYMENT_INACTIVE',
  'ACCOUNT_DELETED',
  'CATEGORY_DELETED',
]);

/** Record recurring payment dialog (`POST /recurring/{id}/records`, M15). */
@Component({
  selector: 'app-record-recurring-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogShell, FieldError, FormField, HlmButton, HlmInput, TranslatePipe],
  templateUrl: './record-recurring-dialog.html',
  styleUrl: './record-recurring-dialog.css',
})
export class RecordRecurringDialog {
  readonly item = input.required<RecurringPaymentResponse>();
  readonly accountLabel = input.required<string>();
  readonly categoryLabel = input.required<string>();
  readonly closed = output<void>();
  readonly recorded = output<RecurringPaymentRecordResponse>();
  readonly stale = output<void>();

  private readonly api = inject(RecurringApi);
  private readonly i18n = inject(I18nService);

  protected readonly showError = showFieldError;
  protected readonly errorMessage = signal<string | null>(null);
  private idempotencyKey = newIdempotencyKey();

  private readonly model = signal<RecordFormModel>({
    actualAmount: '',
    paidDate: todayUtcIsoDate(),
  });

  protected readonly recordForm = form(this.model, (p) => {
    validate(p.actualAmount, ({ value }) =>
      isValidPositiveDecimal(value()) ? undefined : { kind: 'amount' },
    );
    validate(p.paidDate, ({ value }) =>
      ISO_DATE_PATTERN.test(value().trim()) ? undefined : { kind: 'date' },
    );
  });

  protected readonly submitting = computed(() => this.recordForm().submitting());
  protected readonly currency = computed(() => this.item().amount.currency);

  constructor() {
    effect(() => {
      const current = this.item();
      untracked(() => {
        this.idempotencyKey = newIdempotencyKey();
        this.recordForm().reset({
          actualAmount: current.amount.amount,
          paidDate: todayUtcIsoDate(),
        });
        this.errorMessage.set(null);
      });
    });
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    await submit(this.recordForm, () => this.submitRecord());
  }

  private async submitRecord(): Promise<undefined> {
    try {
      const current = this.item();
      const raw = this.model();
      const result = await this.api.recordPayment(current.id, {
        actual_amount: { amount: raw.actualAmount.trim(), currency: current.amount.currency },
        paid_date: raw.paidDate.trim(),
        idempotency_key: this.idempotencyKey,
      });
      this.recorded.emit(result);
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && STALE_CODES.has(err.code)) {
        this.stale.emit();
      }
      this.errorMessage.set(
        err instanceof ApiHttpError ? err.localizedMessage : this.i18n.translateError(err),
      );
    }
    return undefined;
  }
}
