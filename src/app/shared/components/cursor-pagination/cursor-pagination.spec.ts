import { TestBed } from '@angular/core/testing';
import { I18nService } from '../../../core/i18n/services/i18n';
import { CursorPagination } from './cursor-pagination';

describe('CursorPagination', () => {
  let i18n: I18nService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [CursorPagination],
    }).compileComponents();

    i18n = TestBed.inject(I18nService);
    i18n.setLocale('en');
  });

  it('emits loadMore when clicked and disables button while loading', async () => {
    const fixture = TestBed.createComponent(CursorPagination);
    const spy = vi.fn();
    fixture.componentRef.instance.loadMore.subscribe(spy);
    fixture.componentRef.setInput('hasMore', true);
    fixture.componentRef.setInput('loadedCount', 25);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="cursor-count"]')?.textContent?.trim()).toBe(
      'Showing 25 items',
    );

    const btn = el.querySelector<HTMLButtonElement>('button')!;
    expect(btn.disabled).toBe(false);
    btn.click();
    expect(spy).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('loading', true);
    await fixture.whenStable();
    expect(btn.disabled).toBe(true);
    expect(btn.textContent?.trim()).toBe(i18n.t('pagination.loadingMore'));
    btn.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('shows end-of-list caption when hasMore is false and items were loaded', async () => {
    const fixture = TestBed.createComponent(CursorPagination);
    fixture.componentRef.setInput('hasMore', false);
    fixture.componentRef.setInput('loadedCount', 12);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('[data-testid="cursor-end"]')?.textContent?.trim()).toBe(
      i18n.t('pagination.allLoaded'),
    );
  });
});
