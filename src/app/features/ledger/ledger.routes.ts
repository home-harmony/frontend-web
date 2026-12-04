import { Routes } from '@angular/router';

export const ledgerRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/transactions-feed/transactions-feed').then((m) => m.TransactionsFeed),
  },
];
