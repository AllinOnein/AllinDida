import { describe, expect, it, vi } from 'vitest';
import { DateMan } from '../dateMan';
import type { ITask } from '@/api/types/Task';

vi.mock('@/utils/logger', () => ({
	default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe('DateMan regressions', () => {
	const dateMan = new DateMan();

	it.each([
		// [IANA zone, date, expected UTC instant of local midnight]
		['America/New_York', '2026-03-08', '2026-03-08T05:00:00.000+0000'], // DST spring forward day
		['America/New_York', '2026-03-09', '2026-03-09T04:00:00.000+0000'], // day after spring forward
		['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000+0000'], // DST fall back day
		['America/New_York', '2026-11-02', '2026-11-02T05:00:00.000+0000'], // day after fall back
		['Europe/London', '2026-03-29', '2026-03-29T00:00:00.000+0000'], // midnight before DST jump
		['America/Sao_Paulo', '2018-11-04', '2018-11-04T03:00:00.000+0000'], // DST skipped local midnight
	])('resolves midnight in %s on DST transition day %s', (timeZone, date, expectedIso) => {
		const result = dateMan.parseDates(`Some task 📅 ${date}`, timeZone);
		expect(result.dueDate?.isoDate).toBe(expectedIso);
		expect(result.dueDate?.date).toBe(date);
	});

	it('ignores the hasATime difference on completedTime (date-only markdown vs timed stored value)', () => {
		const lineTask = {
			dateHolder: dateMan.parseDates('Some task ✅ 2026-01-02', 'UTC'),
		} as unknown as ITask;
		const cachedHolder = dateMan.getEmptydateHolder();
		cachedHolder.completedTime = {
			hasATime: true,
			date: '2026-01-02',
			time: '12:34',
			isoDate: dateMan.formatDateToISO(new Date('2026-01-02T12:34:00Z')),
			emoji: '✅',
		};
		const cachedTask = { dateHolder: cachedHolder } as unknown as ITask;

		expect(dateMan.areDatesChanged(lineTask, cachedTask)).toBe(false);
	});

	it('still treats all-day vs timed dueDate on the same calendar day as changed', () => {
		const lineTask = {
			dateHolder: dateMan.parseDates('Some task 📅 2026-01-02', 'UTC'),
		} as unknown as ITask;
		const cachedHolder = dateMan.getEmptydateHolder();
		cachedHolder.isAllDay = false;
		cachedHolder.dueDate = {
			hasATime: true,
			date: '2026-01-02',
			time: '12:00',
			isoDate: '2026-01-02T12:00:00.000+0000',
			emoji: '📅',
		};
		const cachedTask = { dateHolder: cachedHolder } as unknown as ITask;

		expect(dateMan.areDatesChanged(lineTask, cachedTask)).toBe(true);
	});
});
