import { Routes } from '@angular/router';

export const accountsRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/accounts-portfolio/accounts-portfolio').then((m) => m.AccountsPortfolio),
  },
  {
    path: ':accountId',
    loadComponent: () =>
      import('./pages/account-detail/account-detail').then((m) => m.AccountDetail),
  },
];
