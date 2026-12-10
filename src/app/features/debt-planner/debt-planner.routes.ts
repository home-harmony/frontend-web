import { Routes } from '@angular/router';

/**
 * U1 adds the portfolio content, U2 `:loanId` and U3 `plan`. `plan` must be declared before
 * `:loanId` so the static segment wins (api-design.md §2.5 route precedence).
 */
export const debtPlannerRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/loans-portfolio/loans-portfolio').then((m) => m.LoansPortfolio),
  },
  {
    path: ':loanId',
    loadComponent: () => import('./pages/loan-detail/loan-detail').then((m) => m.LoanDetail),
  },
];
