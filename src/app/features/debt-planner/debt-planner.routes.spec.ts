import { debtPlannerRoutes } from './debt-planner.routes';

describe('debtPlannerRoutes', () => {
  it('declares the static plan route before :loanId so "plan" is never read as a loan id', () => {
    const paths = debtPlannerRoutes.map((route) => route.path);
    expect(paths).toContain('plan');
    expect(paths.indexOf('plan')).toBeLessThan(paths.indexOf(':loanId'));
  });
});
