import { describe, expect, it } from 'vitest';
import { isValid } from '@/api/utils/validate';

describe('isValid', () => {
	it.each([
		null,
		undefined,
		'undefined',
		'',
		[],
		{},
		NaN,
		Infinity,
		-Infinity,
	])('rejects empty/invalid value %s', (value) => {
		expect(isValid(value)).toBe(false);
	});

	it.each([
		0,
		false,
		42,
		true,
		'text',
		[1],
		{ a: 1 },
	])('accepts meaningful value %s', (value) => {
		expect(isValid(value)).toBe(true);
	});
});
