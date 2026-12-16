import { InvalidResponseError } from '../../../core/http/models/invalid-response-error';
import {
  parseGoalContributionPage,
  parseGoalContributionResponse,
  parseGoalResponse,
  parseListGoalsResponse,
} from './goals-dto';

const GOAL_PAYLOAD = {
  id: 'eeeeeeee-0000-4000-8000-000000000001',
  family_id: '11111111-1111-4111-8111-111111111111',
  name: 'Summer Trip',
  target_amount: { amount: '1200.00', currency: 'EUR' },
  target_date: '2027-06-01',
  linked_account_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  color: '#1A5F3E',
  icon: 'plane',
  status: 'in_progress',
  current_saved: { amount: '100.00', currency: 'EUR' },
  progress_percent: '8.33',
  pace: 'on_track',
  required_monthly_contribution: { amount: '220.00', currency: 'EUR' },
  created_at: '2026-12-01T09:00:00Z',
  deleted_at: null,
  extra_server_field: 'stripped',
};

const CONTRIBUTION_PAYLOAD = {
  id: '019b0000-0000-7000-8000-000000000001',
  goal_id: GOAL_PAYLOAD.id,
  amount: { amount: '100.00', currency: 'EUR' },
  contributed_date: '2026-12-14',
  source_account_id: 'aaaaaaaa-0000-4000-8000-000000000002',
  destination_account_id: GOAL_PAYLOAD.linked_account_id,
  recorded_by: 'm-1',
  note: 'Monthly deposit',
  ledger_status: 'pending',
  linked_transaction_id: null,
  reversed_at: null,
  reversed_by: null,
  reversal_transaction_id: null,
  idempotency_key: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
  created_at: '2026-12-14T10:00:00Z',
  unknown_extra: 42,
};

describe('goals-dto Zod schemas', () => {
  it('parses goal and list responses and strips unknown keys', () => {
    const parsed = parseGoalResponse(GOAL_PAYLOAD);
    expect(parsed.name).toBe('Summer Trip');
    expect(parsed.progress_percent).toBe('8.33');
    expect('extra_server_field' in parsed).toBe(false);

    const list = parseListGoalsResponse({ items: [GOAL_PAYLOAD] });
    expect(list.items.length).toBe(1);
  });

  it('parses unknown status/pace/ledger_status enum values tolerantly', () => {
    const goal = parseGoalResponse({
      ...GOAL_PAYLOAD,
      status: 'future_status',
      pace: 'future_pace',
    });
    expect(goal.status).toBe('future_status');
    expect(goal.pace).toBe('future_pace');

    const contribution = parseGoalContributionResponse({
      ...CONTRIBUTION_PAYLOAD,
      ledger_status: 'future_ledger_state',
    });
    expect(contribution.ledger_status).toBe('future_ledger_state');

    const page = parseGoalContributionPage({
      items: [CONTRIBUTION_PAYLOAD],
      next_cursor: null,
      has_more: false,
    });
    expect(page.items[0].note).toBe('Monthly deposit');
    expect('unknown_extra' in page.items[0]).toBe(false);
  });

  it('throws InvalidResponseError on malformed payloads', () => {
    expect(() => parseGoalResponse({ id: 'g-1' })).toThrow(InvalidResponseError);
    expect(() => parseGoalContributionPage({ items: 'bad' })).toThrow(InvalidResponseError);
  });
});
