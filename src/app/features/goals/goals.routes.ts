import { Routes } from '@angular/router';

export const goalsRoutes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/goals-list/goals-list').then((m) => m.GoalsList),
  },
];
