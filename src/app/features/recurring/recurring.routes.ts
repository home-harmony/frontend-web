import { Routes } from '@angular/router';

export const recurringRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/recurring-list/recurring-list').then((m) => m.RecurringList),
  },
];
