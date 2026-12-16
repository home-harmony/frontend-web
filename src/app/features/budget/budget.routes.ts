import { Routes } from '@angular/router';

export const budgetRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/monthly-budget/monthly-budget').then((m) => m.MonthlyBudget),
  },
];
