import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { LoanResponse } from '../../models/debt-dto';
import { DeleteLoanDialog } from './delete-loan-dialog';

const API_URL = 'https://api.example.test/dev';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const LOAN = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  name: 'Family car',
  current_balance: { amount: '96420.00', currency: 'MDL' },
} as LoanResponse;

function problem(status: number, code: string): object {
  return {
    type: `urn:home-harmony:error:${code.toLowerCase()}`,
    title: 'Error',
    status,
    code,
    detail: 'raw detail',
  };
}

describe('DeleteLoanDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [DeleteLoanDialog],
      providers: [
        { provide: APP_CONFIG, useValue: TEST_CONFIG },
        { provide: AuthService, useValue: { getValidIdToken: vi.fn().mockResolvedValue('tok') } },
        provideHttpClient(withInterceptors([problemDetailsInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  afterEach(() => {
    httpTesting.verify();
  });

  async function open(): Promise<{ fixture: ComponentFixture<DeleteLoanDialog>; deleted: ReturnType<typeof vi.fn> }> {
    const fixture = TestBed.createComponent(DeleteLoanDialog);
    const deleted = vi.fn();
    fixture.componentInstance.deleted.subscribe(deleted);
    fixture.componentRef.setInput('loan', LOAN);
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-testid="confirm-delete-loan"]')!
      .click();
    return { fixture, deleted };
  }

  it('deletes the loan', async () => {
    const { deleted } = await open();
    const req = httpTesting.expectOne(`${API_URL}/loans/${LOAN.id}`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    expect(deleted).toHaveBeenCalledWith(LOAN.id);
  });

  it('treats 410 LOAN_DELETED as already gone', async () => {
    const { deleted } = await open();
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN.id}`)
      .flush(problem(410, 'LOAN_DELETED'), { status: 410, statusText: 'Gone' });
    await Promise.resolve();
    expect(deleted).toHaveBeenCalledWith(LOAN.id);
  });

  it('shows the localized message on 403', async () => {
    const { fixture, deleted } = await open();
    httpTesting
      .expectOne(`${API_URL}/loans/${LOAN.id}`)
      .flush(problem(403, 'INSUFFICIENT_ROLE'), { status: 403, statusText: 'Forbidden' });
    await Promise.resolve();
    await fixture.whenStable();
    expect(deleted).not.toHaveBeenCalled();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent?.trim(),
    ).toBe(i18n.t('errors.INSUFFICIENT_ROLE'));
  });
});
