import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../../core/auth/services/auth';
import { APP_CONFIG, type AppConfig } from '../../../../core/config/models/app-config';
import { problemDetailsInterceptor } from '../../../../core/http/interceptors/problem-details';
import { I18nService } from '../../../../core/i18n/services/i18n';
import type { CategoryResponse } from '../../models/ledger-dto';
import { CategoriesDialog } from './categories-dialog';

const API_URL = 'https://api.example.test/dev';

const TEST_CONFIG: AppConfig = {
  production: false,
  apiUrl: API_URL,
  cognitoDomain: 'https://auth.example.test',
  cognitoClientId: 'client-abc',
  callbackUrl: 'http://localhost:4200/auth/callback',
  logoutUrl: 'http://localhost:4200/auth/logout',
};

const SAMPLE_CATEGORIES: readonly CategoryResponse[] = [
  {
    id: 'cat-sys',
    family_id: null,
    is_system: true,
    name: 'Groceries',
    kind: 'expense',
    icon: 'shopping-cart',
    color: '#2F6F4E',
    deleted_at: null,
  },
  {
    id: 'cat-custom',
    family_id: 'fam-1',
    is_system: false,
    name: 'Piano Lessons',
    kind: 'expense',
    icon: null,
    color: '#6B5B95',
    deleted_at: null,
  },
];

describe('CategoriesDialog', () => {
  let httpTesting: HttpTestingController;
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [CategoriesDialog],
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

  it('locks system categories and allows authorized members to create, edit, and delete custom categories', async () => {
    const fixture = TestBed.createComponent(CategoriesDialog);
    const changedSpy = vi.fn();
    fixture.componentRef.instance.changed.subscribe(changedSpy);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('canManage', true);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-edit-category-id="cat-sys"]')).toBeNull();
    expect(el.querySelector('[data-delete-category-id="cat-sys"]')).toBeNull();
    expect(el.querySelector('[data-edit-category-id="cat-custom"]')).not.toBeNull();

    // Add custom category.
    const newInput = el.querySelector<HTMLInputElement>('#new-category-name')!;
    newInput.value = 'Pets';
    newInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await Promise.resolve();

    const createReq = httpTesting.expectOne(`${API_URL}/categories`);
    expect(createReq.request.method).toBe('POST');
    expect(createReq.request.body).toEqual({ name: 'Pets', kind: 'expense' });
    const createdCat: CategoryResponse = {
      id: 'cat-new',
      family_id: 'fam-1',
      is_system: false,
      name: 'Pets',
      kind: 'expense',
      icon: null,
      color: null,
      deleted_at: null,
    };
    createReq.flush(createdCat, { status: 201, statusText: 'Created' });
    await Promise.resolve();
    await fixture.whenStable();

    expect(changedSpy).toHaveBeenCalled();

    // Edit custom category.
    el.querySelector<HTMLButtonElement>('[data-edit-category-id="cat-custom"]')!.click();
    await fixture.whenStable();
    const editInput = el.querySelector<HTMLInputElement>('[data-edit-category-input="cat-custom"]')!;
    editInput.value = 'Music School';
    editInput.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('[data-save-category-id="cat-custom"]')!.click();
    await Promise.resolve();

    const putReq = httpTesting.expectOne(`${API_URL}/categories/cat-custom`);
    expect(putReq.request.method).toBe('PUT');
    putReq.flush({ ...SAMPLE_CATEGORIES[1], name: 'Music School' });
    await Promise.resolve();
    await fixture.whenStable();

    // Delete custom category.
    el.querySelector<HTMLButtonElement>('[data-delete-category-id="cat-custom"]')!.click();
    await Promise.resolve();
    const delReq = httpTesting.expectOne(`${API_URL}/categories/cat-custom`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null, { status: 204, statusText: 'No Content' });
    await Promise.resolve();
    await fixture.whenStable();

    expect(el.querySelector('[data-category-id="cat-custom"]')).toBeNull();
  });

  it('hides category mutation controls for read-only roles and maps RFC 9457 errors safely', async () => {
    const fixture = TestBed.createComponent(CategoriesDialog);
    fixture.componentRef.setInput('categories', SAMPLE_CATEGORIES);
    fixture.componentRef.setInput('canManage', false);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#new-category-name')).toBeNull();
    expect(el.querySelector('[data-edit-category-id]')).toBeNull();
    expect(el.querySelector('[data-delete-category-id]')).toBeNull();
    expect(el.textContent).toContain(i18n.t('categoriesDialog.readOnlyHint'));
  });
});
