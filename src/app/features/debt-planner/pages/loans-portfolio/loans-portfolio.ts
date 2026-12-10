import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HlmCardImports } from '@spartan-ng/helm/card';
import { WorkspaceStore } from '../../../../core/context/stores/workspace';
import { TranslatePipe } from '../../../../core/i18n/pipes/translate';

/**
 * `/workspace/loans`. U0 ships the route, its access check and the page frame; the loan list,
 * dialogs and loan kinds arrive in U1 after mock M1 is approved.
 */
@Component({
  selector: 'app-loans-portfolio',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmCardImports, TranslatePipe],
  templateUrl: './loans-portfolio.html',
})
export class LoansPortfolio {
  protected readonly workspaceStore = inject(WorkspaceStore);
}
