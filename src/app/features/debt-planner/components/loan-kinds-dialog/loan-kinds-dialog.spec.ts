import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { LoanKindResponse } from '../../models/debt-dto';
import { LoanKindsDialog } from './loan-kinds-dialog';

const API_URL = 'https://api.example.test/dev';
const FAMILY_ID = '11111111-1111-4111-8111-111111111111';
const KIND_MORTGAGE = 'aaaaaaaa-0000-4000-8000-000000000001';
const KIND_LEASING = 'aaaaaaaa-0000-4000-8000-000000000002';
const KIND_DELETED = 'aaaaaaaa-0000-4000-8000-000000000003';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const KINDS: readonly LoanKindResponse[] = [
  { id: KIND_MORTGAGE, family_id: null, is_system: true, code: 'mortgage', name: 'Mortgage', deleted_at: null },
  { id: KIND_LEASING, family_id: FAMILY_ID, is_system: false, code: 'custom_0123456789ab', name: 'Leasing', deleted_at: null },
  { id: KIND_DELETED, family_id: FAMILY_ID, is_system: false, code: 'custom_ba9876543210', name: 'Old kind', deleted_at: '2026-11-01T00:00:00Z' },
];

describe('LoanKindsDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoanKindsDialog],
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

  async function open(
    canManage: boolean,
  ): Promise<{ fixture: ComponentFixture<LoanKindsDialog>; el: HTMLElement; changed: ReturnType<typeof vi.fn> }> {
    const fixture = TestBed.createComponent(LoanKindsDialog);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.componentRef.setInput('kinds', KINDS);
    fixture.componentRef.setInput('usage', new Map([[KIND_LEASING, 2]]));
    fixture.componentRef.setInput('canManage', canManage);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement, changed };
  }

  it('lists system kinds read-only, translated, and hides deleted family kinds', async () => {
    const { el } = await open(true);
    const system = el.querySelector('[data-testid="system-kinds"]')!;
    expect(system.textContent).toContain(i18n.t('debt.kind.mortgage'));
    expect(system.querySelector('button')).toBeNull();
    const family = el.querySelector('[data-testid="family-kinds"]')!;
    expect(family.textContent).toContain('Leasing');
    expect(family.textContent).toContain('loans: 2');
    expect(family.textContent).not.toContain('Old kind');
  });

  it('hides every action from a read-only viewer', async () => {
    const { el } = await open(false);
    expect(el.querySelector('[data-testid="add-kind-form"]')).toBeNull();
    expect(el.querySelector('[data-rename-kind-id]')).toBeNull();
    expect(el.querySelector('[data-delete-kind-id]')).toBeNull();
  });

  it('creates a kind with a trimmed name', async () => {
    const { fixture, el, changed } = await open(true);
    const input = el.querySelector<HTMLInputElement>('[data-testid="new-kind-input"]')!;
    input.value = '  Credit Prima Casa ';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('[data-testid="add-kind-form"]')!.dispatchEvent(
      new Event('submit'),
    );

    const req = httpTesting.expectOne(`${API_URL}/loan-kinds`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Credit Prima Casa' });
    req.flush({ ...KINDS[1], id: 'new', name: 'Credit Prima Casa' }, { status: 201, statusText: 'Created' });
    await Promise.resolve();
    await fixture.whenStable();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('');
  });

  it('renames and deletes a family kind', async () => {
    const { fixture, el, changed } = await open(true);
    el.querySelector<HTMLButtonElement>(`[data-rename-kind-id="${KIND_LEASING}"]`)!.click();
    await fixture.whenStable();
    const renameInput = el.querySelector<HTMLInputElement>(`[data-kind-id="${KIND_LEASING}"] input`)!;
    renameInput.value = 'Car leasing';
    renameInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="save-rename-btn"]')!.click();

    const rename = httpTesting.expectOne(`${API_URL}/loan-kinds/${KIND_LEASING}`);
    expect(rename.request.method).toBe('PUT');
    expect(rename.request.body).toEqual({ name: 'Car leasing' });
    rename.flush({ ...KINDS[1], name: 'Car leasing' });
    await Promise.resolve();
    await fixture.whenStable();

    el.querySelector<HTMLButtonElement>(`[data-delete-kind-id="${KIND_LEASING}"]`)!.click();
    const del = httpTesting.expectOne(`${API_URL}/loan-kinds/${KIND_LEASING}`);
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('maps 410 LOAN_KIND_DELETED and still asks for a reload', async () => {
    const { fixture, el, changed } = await open(true);
    el.querySelector<HTMLButtonElement>(`[data-delete-kind-id="${KIND_LEASING}"]`)!.click();
    httpTesting.expectOne(`${API_URL}/loan-kinds/${KIND_LEASING}`).flush(
      { type: 'urn:home-harmony:error:loan_kind_deleted', title: 'Gone', status: 410, code: 'LOAN_KIND_DELETED', detail: 'gone' },
      { status: 410, statusText: 'Gone' },
    );
    await Promise.resolve();
    await fixture.whenStable();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      i18n.t('errors.LOAN_KIND_DELETED'),
    );
  });
});
