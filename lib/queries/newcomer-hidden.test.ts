import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Newcomers (стаж 0, owner 2026-11-26) are left out of every chart and «top» of
 * an open year. These reads are database-shaped, so this records what each one
 * ASKS the database and checks that every staff filter carries the rule.
 */
const calls: unknown[] = [];
vi.mock('@/lib/db', () => {
  const method = (answer: unknown) =>
    vi.fn(async (args: unknown) => {
      calls.push(args);
      return answer;
    });
  const model = () => ({
    findMany: method([]),
    findUnique: method(null),
    findFirst: method(null),
    count: method(0),
  });
  return {
    db: {
      staff: model(),
      department: model(),
      faculty: model(),
      ratingEntry: model(),
      ratingTemplate: { ...model(), findMany: method([{ year: 2026, status: 'ACTIVE' }]) },
    },
  };
});

import { EXPECTED_IN_RATING } from '@/lib/staff/newcomer';
import { getDashboard } from './get-dashboard';
import { getDepartmentChart, getDepartmentStaffChart, getReportData } from './get-rating-chart';
import { getTopStaff } from './get-top-staff';
import { getYearTrend } from './get-year-trend';

/** Every `isExternalPartTimer: false` filter (the rating's) also carries the newcomer rule */
function everyRatedFilterHidesNewcomers() {
  const rule = JSON.stringify(EXPECTED_IN_RATING);
  const text = JSON.stringify(calls);
  expect(text).toContain(rule);
  // as many rule copies as rating filters: none was missed
  const rated = text.split('"isExternalPartTimer":false').length - 1;
  const hidden = text.split(rule).length - 1;
  expect(hidden).toBe(rated);
}

beforeEach(() => {
  calls.length = 0;
});

describe('an open year hides newcomers from', () => {
  it('the dashboard', async () => {
    await getDashboard(2026);
    everyRatedFilterHidesNewcomers();
  });

  it('the кафедри chart', async () => {
    await getDepartmentChart(2026, 'total');
    everyRatedFilterHidesNewcomers();
  });

  it('one кафедра’s staff chart', async () => {
    await getDepartmentStaffChart('d1', 2026, 'total');
    everyRatedFilterHidesNewcomers();
  });

  it('the PDF report', async () => {
    await getReportData(2026);
    everyRatedFilterHidesNewcomers();
  });

  it('the «top»', async () => {
    await getTopStaff(2026);
    everyRatedFilterHidesNewcomers();
  });

  it('the trend', async () => {
    await getYearTrend();
    everyRatedFilterHidesNewcomers();
  });
});
