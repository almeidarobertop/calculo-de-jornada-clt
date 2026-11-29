"use strict";

/** Converts between clock strings, elapsed minutes, and local calendar dates. */
const journeyTime = (() => {
	const MINUTES_PER_HOUR = 60;
	const HOURS_PER_DAY = 24;
	const MINUTES_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR;
	const MILLISECONDS_PER_DAY = 86_400_000;

	/**
	 * Formats a date using its local calendar day.
	 * @param {Date} date
	 * @returns {string} A YYYY-MM-DD date.
	 */
	function formatLocalDate(date) {
		const year = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, "0");
		const day = String(date.getDate()).padStart(2, "0");
		return `${year}-${month}-${day}`;
	}

	/**
	 * Counts local calendar days independently of daylight saving time.
	 * @param {string} startDate - The local date of the journey.
	 * @param {Date} date
	 * @returns {number}
	 */
	function getDayOffset(startDate, date) {
		const [year, month, day] = startDate.split("-").map(Number);
		const startDay = Date.UTC(year, month - 1, day);
		const currentDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
		return Math.round((currentDay - startDay) / MILLISECONDS_PER_DAY);
	}

	/**
	 * Gets the current time in minutes from midnight on the journey date.
	 * @param {Date} date
	 * @param {number} dayOffset
	 * @returns {number}
	 */
	function getCurrentMinutes(date, dayOffset) {
		return dayOffset * MINUTES_PER_DAY + date.getHours() * MINUTES_PER_HOUR + date.getMinutes();
	}

	/**
	 * Parses a 24-hour HH:MM value.
	 * @param {string} value
	 * @returns {number|null}
	 */
	function parseTime(value) {
		if (!/^\d{2}:\d{2}$/.test(value)) return null;

		const [hours, minutes] = value.split(":").map(Number);
		return hours < HOURS_PER_DAY && minutes < MINUTES_PER_HOUR
			? hours * MINUTES_PER_HOUR + minutes
			: null;
	}

	/**
	 * Places a clock time before the journey start on the following day.
	 * @param {string} value
	 * @param {number|null} start
	 * @returns {number|null}
	 */
	function getRelativeTime(value, start) {
		const time = parseTime(value);
		if (time === null || start === null) return time;
		return time < start ? time + MINUTES_PER_DAY : time;
	}

	/**
	 * Normalizes an interval, allowing its return to cross midnight.
	 * @param {string} startValue
	 * @param {string} endValue
	 * @param {number|null} journeyStart
	 * @returns {{start: number|null, end: number|null}}
	 */
	function getInterval(startValue, endValue, journeyStart) {
		const start = getRelativeTime(startValue, journeyStart);
		const end = getRelativeTime(endValue, journeyStart);

		return {
			start,
			end: end !== null && start !== null && end < start ? end + MINUTES_PER_DAY : end
		};
	}

	/**
	 * Formats minutes as a clock time, wrapping at midnight.
	 * @param {number} value
	 * @returns {string}
	 */
	function formatClock(value) {
		const minutes = ((value % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
		const hours = String(Math.floor(minutes / MINUTES_PER_HOUR)).padStart(2, "0");
		return `${hours}:${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}`;
	}

	/**
	 * Formats the absolute magnitude of a balance or break in hours and minutes.
	 * @param {number} value
	 * @returns {string}
	 */
	function formatDuration(value) {
		const minutes = Math.abs(value);
		const hours = Math.floor(minutes / MINUTES_PER_HOUR);
		return `${hours}h${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}`;
	}

	return {
		MINUTES_PER_HOUR, MINUTES_PER_DAY, formatLocalDate, getDayOffset, getCurrentMinutes,
		parseTime, getRelativeTime, getInterval, formatClock, formatDuration
	};
})();
