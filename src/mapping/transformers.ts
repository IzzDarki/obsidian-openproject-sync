import { failure, Result, success } from '../util/result';

/**
 * Parses an ISO 8601 duration (e.g. "PT2H30M", "P1D", "PT45M") into total hours.
 */
export function parseIsoDurationToHours(
	duration: string | null | undefined,
): Result<number | null, string> {
	if (!duration) {
		return success(null);
	}
	const trimmed = duration.trim();
	if (!trimmed) {
		return success(null);
	}

	const regex =
		/^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;
	const match = trimmed.match(regex);
	if (!match) {
		return failure(`Invalid ISO 8601 duration: "${duration}"`);
	}

	const [, years, months, weeks, days, hours, minutes, seconds] = match;
	let totalHours = 0;
	if (years) totalHours += Number.parseFloat(years) * 365 * 24;
	if (months) totalHours += Number.parseFloat(months) * 30 * 24;
	if (weeks) totalHours += Number.parseFloat(weeks) * 7 * 24;
	if (days) totalHours += Number.parseFloat(days) * 24;
	if (hours) totalHours += Number.parseFloat(hours);
	if (minutes) totalHours += Number.parseFloat(minutes) / 60;
	if (seconds) totalHours += Number.parseFloat(seconds) / 3600;

	return success(Math.round(totalHours * 100) / 100);
}

/**
 * Formats a number of hours into an ISO 8601 duration string (e.g. 2.5 -> "PT2H30M").
 */
export function formatHoursToIsoDuration(
	hours: number | null | undefined,
): Result<string | null, string> {
	if (hours === null || hours === undefined) {
		return success(null);
	}
	if (!Number.isFinite(hours) || hours < 0) {
		return failure(`Invalid hours amount: "${hours}"`);
	}
	if (hours === 0) {
		return success('PT0M');
	}

	const wholeHours = Math.floor(hours);
	const remainderMinutes = Math.round((hours - wholeHours) * 60);

	let out = 'PT';
	if (wholeHours > 0) out += `${wholeHours}H`;
	if (remainderMinutes > 0) out += `${remainderMinutes}M`;
	if (out === 'PT') out = 'PT0M';

	return success(out);
}

/**
 * Normalizes date to YYYY-MM-DD.
 */
export function normalizeDate(
	val: string | null | undefined,
): Result<string | null, string> {
	if (!val) return success(null);
	const trimmed = val.trim();
	if (!trimmed) return success(null);
	const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
	if (match && match[1]) {
		return success(match[1]);
	}
	return failure(`Invalid date string: "${val}"`);
}

/**
 * Normalizes date-time to ISO YYYY-MM-DDTHH:mm:ss.
 * Supports date-only inputs by appending T00:00:00.
 */
export function normalizeDateTime(
	val: string | null | undefined,
): Result<string | null, string> {
	if (!val) return success(null);
	const trimmed = val.trim();
	if (!trimmed) return success(null);

	// Matches YYYY-MM-DDTHH:mm:ss with optional milliseconds/timezone
	const fullMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/);
	if (fullMatch && fullMatch[1]) {
		return success(fullMatch[1]);
	}

	// Date only: YYYY-MM-DD -> YYYY-MM-DDT00:00:00
	const dateOnlyMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})$/);
	if (dateOnlyMatch && dateOnlyMatch[1]) {
		return success(`${dateOnlyMatch[1]}T00:00:00`);
	}

	return failure(`Invalid date-time string: "${val}"`);
}
