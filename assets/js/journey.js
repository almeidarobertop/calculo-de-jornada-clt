"use strict";

/**
 * @typedef {Object} JourneySettings
 * @property {string} target
 * @property {string} lunchDuration
 */

/**
 * @typedef {Object} JourneyValues
 * @property {string} start
 * @property {string} lunchStart
 * @property {string} lunchEnd
 * @property {string} finish
 */

/**
 * @typedef {Object} Pause
 * @property {string} start
 * @property {string} end
 */

/**
 * @typedef {Object} JourneySummary
 * @property {number} predicted
 * @property {number} difference
 * @property {boolean} withinTolerance
 * @property {boolean} isBeforeStart
 * @property {boolean} hasOvertimeWarning
 */

/** Validates workday marks and calculates forecasts, balances, and expiry. */
const journeyRules = (() => {
	const { MINUTES_PER_HOUR, MINUTES_PER_DAY, parseTime, getRelativeTime, getInterval,
		formatClock, getDayOffset, getCurrentMinutes } = journeyTime;
	const TOLERANCE_MINUTES = 5;
	const OVERTIME_WARNING_HOURS = 2;
	const OVERTIME_WARNING_MINUTES = OVERTIME_WARNING_HOURS * MINUTES_PER_HOUR;
	const EXPIRY_DELAY_MINUTES = 2 * MINUTES_PER_HOUR;
	const SHORT_JOURNEY_LIMIT = 4 * MINUTES_PER_HOUR;
	const MEDIUM_JOURNEY_LIMIT = 6 * MINUTES_PER_HOUR;
	const MEDIUM_JOURNEY_BREAK_MINUTES = 15;

	/** Validation codes shared with the view and pause form. */
	const issue = Object.freeze({
		INVALID_NEW_PAUSE: "invalidNewPause",
		INVALID_TIMES: "invalidTimes",
		LUNCH_START_REQUIRED: "lunchStartRequired",
		LUNCH_REQUIRED: "lunchRequired",
		INVALID_PAUSE_TIMES: "invalidPauseTimes",
		INVALID_BREAK_ORDER: "invalidBreakOrder",
		BREAK_OUTSIDE_JOURNEY: "breakOutsideJourney",
		BREAK_AFTER_FINISH: "breakAfterFinish",
		OVERLAPPING_BREAKS: "overlappingBreaks",
		INVALID_FINISH: "invalidFinish",
		TARGET_REQUIRED: "targetRequired",
		LUNCH_DURATION_REQUIRED: "lunchDurationRequired",
		START_REQUIRED: "startRequired"
	});

	/**
	 * Gets the default break under the general rule in Article 71 of the CLT.
	 * @param {number|null} target - The workday target in minutes.
	 * @returns {number|null} The default break, or null until the target is valid.
	 */
	function getDefaultLunchDuration(target) {
		if (!target) return null;
		if (target <= SHORT_JOURNEY_LIMIT) return 0;
		if (target <= MEDIUM_JOURNEY_LIMIT) return MEDIUM_JOURNEY_BREAK_MINUTES;
		return MINUTES_PER_HOUR;
	}

	/**
	 * Resolves the selected break, using the default when the setting is empty.
	 * @param {JourneySettings} settings
	 * @returns {number|null}
	 */
	function resolveLunchDuration({ target, lunchDuration }) {
		const defaultDuration = getDefaultLunchDuration(parseTime(target));
		if (!lunchDuration) return defaultDuration;

		const duration = parseTime(lunchDuration);
		return duration === 0 && defaultDuration !== 0 ? null : duration;
	}

	/**
	 * Suggests a lunch return using the configured break duration.
	 * @param {string} lunchStart
	 * @param {JourneySettings} settings
	 * @param {boolean} suggestedLunch
	 * @returns {string|null} The return to write, or null to keep the existing value.
	 */
	function getSuggestedLunchReturn(lunchStart, settings, suggestedLunch) {
		const start = parseTime(lunchStart);
		const duration = resolveLunchDuration(settings);
		if (start === null || !duration) return suggestedLunch ? "" : null;
		return formatClock(start + duration);
	}

	/**
	 * Sorts pauses by their start relative to the entry and identifies their display group.
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @returns {{pause: Pause, beforeLunch: boolean}[]}
	 */
	function orderPauses(values, pauses) {
		const start = parseTime(values.start);
		const lunchStart = getRelativeTime(values.lunchStart, start);
		return pauses
			.map((pause) => ({ pause, start: getRelativeTime(pause.start, start) }))
			.sort((first, second) => first.start - second.start)
			.map((entry) => ({
				pause: entry.pause,
				beforeLunch: lunchStart === null || entry.start < lunchStart
			}));
	}

	/**
	 * Normalizes the marks onto the same minute timeline.
	 * @param {JourneySettings} settings
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @returns {{start: number|null, target: number|null, lunchDuration: number|null, lunch: object, finish: number|null, breaks: object[]}}
	 */
	function readMarks(settings, values, pauses) {
		const start = parseTime(values.start);
		const target = parseTime(settings.target);
		const lunchDuration = resolveLunchDuration(settings);
		const lunch = getInterval(values.lunchStart, values.lunchEnd, start);
		const finish = getRelativeTime(values.finish, start);
		const breaks = pauses.map((pause) => getInterval(pause.start, pause.end, start));

		if (lunch.start !== null) breaks.push(lunch);
		breaks.sort((first, second) => first.start - second.start);

		return { start, target, lunchDuration, lunch, finish, breaks };
	}

	/**
	 * Returns the first break validation issue in chronological order.
	 * @param {ReturnType<typeof readMarks>} marks
	 * @returns {string|null}
	 */
	function validateBreaks({ breaks, start, finish }) {
		for (const [index, current] of breaks.entries()) {
			const previous = breaks[index - 1];
			if (current.end !== null && current.end <= current.start) return issue.INVALID_BREAK_ORDER;
			if (start !== null && current.end !== null && current.end >= start + MINUTES_PER_DAY) {
				return issue.BREAK_OUTSIDE_JOURNEY;
			}
			if (finish !== null && (current.end === null || current.end > finish)) {
				return issue.BREAK_AFTER_FINISH;
			}
			if (previous && (previous.end === null || current.start < previous.end)) {
				return issue.OVERLAPPING_BREAKS;
			}
		}

		// Without an entry time, compare an overnight return with the first break.
		const lastBreak = breaks[breaks.length - 1];
		if (start === null && breaks.length > 1 && lastBreak.end > MINUTES_PER_DAY &&
			lastBreak.end - MINUTES_PER_DAY > breaks[0].start) {
			return issue.OVERLAPPING_BREAKS;
		}
		return null;
	}

	/**
	 * Returns the first validation issue, preserving the display priority.
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @param {ReturnType<typeof readMarks>} marks
	 * @returns {string|null}
	 */
	function validateMarks(values, pauses, marks) {
		const { start, target, lunchDuration, lunch, finish } = marks;
		if (Object.values(values).some((value) => value && parseTime(value) === null)) {
			return issue.INVALID_TIMES;
		}
		if (lunch.end !== null && lunch.start === null) return issue.LUNCH_START_REQUIRED;
		if (finish !== null && lunch.end === null && (lunch.start !== null || lunchDuration > 0)) {
			return issue.LUNCH_REQUIRED;
		}
		if (pauses.some((pause) => parseTime(pause.start) === null || parseTime(pause.end) === null)) {
			return issue.INVALID_PAUSE_TIMES;
		}

		const breakIssue = validateBreaks(marks);
		if (breakIssue) return breakIssue;
		if (start !== null && finish === start) return issue.INVALID_FINISH;
		if (!target) return issue.TARGET_REQUIRED;
		if (lunchDuration === null) return issue.LUNCH_DURATION_REQUIRED;
		if (start === null && (lunch.start !== null || lunch.end !== null || finish !== null || pauses.length)) {
			return issue.START_REQUIRED;
		}
		return null;
	}

	/**
	 * Evaluates user marks once for validation and subsequent calculations.
	 * @param {JourneySettings} settings
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @returns {{marks: ReturnType<typeof readMarks>, error: string|null}}
	 */
	function evaluateJourney(settings, values, pauses) {
		const marks = readMarks(settings, values, pauses);
		return { marks, error: validateMarks(values, pauses, marks) };
	}

	/**
	 * Checks a candidate pause while allowing the entry and settings to be filled later.
	 * @param {JourneySettings} settings
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @param {Pause} candidate
	 * @returns {string|null}
	 */
	function validateNewPause(settings, values, pauses, candidate) {
		const start = parseTime(candidate.start);
		const end = parseTime(candidate.end);
		if (start === null || end === null || start === end) return issue.INVALID_NEW_PAUSE;

		const { error } = evaluateJourney(settings, values, [...pauses, candidate]);
		const canCompleteLater = [issue.START_REQUIRED, issue.TARGET_REQUIRED, issue.LUNCH_DURATION_REQUIRED];
		return canCompleteLater.includes(error) ? null : error;
	}

	/**
	 * Calculates the finish forecast from valid marks and the current time.
	 * @param {ReturnType<typeof readMarks>} marks
	 * @param {number} current
	 * @returns {number}
	 */
	function predictFinish({ start, target, lunchDuration, lunch, breaks }, current) {
		const completedBreaks = breaks.reduce((total, pause) => {
			return pause.end === null ? total : total + pause.end - pause.start;
		}, 0);

		let assumedLunch = 0;
		if (lunch.start === null) {
			assumedLunch = lunchDuration;
		} else if (lunch.end === null) {
			assumedLunch = Math.max(lunchDuration, current - lunch.start);
		}
		return start + target + completedBreaks + assumedLunch;
	}

	/**
	 * Calculates the projected or recorded work balance and forecast.
	 * @param {ReturnType<typeof readMarks>} marks
	 * @param {number} current
	 * @returns {JourneySummary}
	 */
	function calculateSummary(marks, current) {
		const { start, target, finish, breaks } = marks;
		const end = finish ?? current;
		const worked = breaks.reduce((total, pause) => {
			const overlap = Math.min(end, pause.end ?? end) - Math.max(start, pause.start);
			return total - Math.max(0, overlap);
		}, Math.max(0, end - start));
		const predicted = predictFinish(marks, current);
		const difference = worked - target;
		const isBeforeStart = finish === null && current < start;

		return {
			predicted,
			difference,
			withinTolerance: Math.abs(end - predicted) <= TOLERANCE_MINUTES,
			isBeforeStart,
			hasOvertimeWarning: difference > OVERTIME_WARNING_MINUTES && !isBeforeStart
		};
	}

	/**
	 * Builds the forecast and balance for a journey at the supplied local time.
	 * @param {JourneySettings} settings
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @param {string} date
	 * @param {Date} now
	 * @returns {{marks: ReturnType<typeof readMarks>, error: string|null, summary: JourneySummary|null, current: number, dayOffset: number}}
	 */
	function getJourneyOverview(settings, values, pauses, date, now) {
		const dayOffset = getDayOffset(date, now);
		const current = getCurrentMinutes(now, dayOffset);
		const { marks, error } = evaluateJourney(settings, values, pauses);
		const summary = error || marks.start === null ? null : calculateSummary(marks, current);
		return { marks, error, summary, current, dayOffset };
	}

	/**
	 * Checks whether a previous day's marks are eligible for clearing.
	 * @param {JourneySettings} settings
	 * @param {JourneyValues} values
	 * @param {Pause[]} pauses
	 * @param {number} current - Minutes since midnight of the journey date.
	 * @returns {boolean}
	 */
	function canExpireJourney(settings, values, pauses, current) {
		const { marks, error } = evaluateJourney(settings, values, pauses);
		if (marks.start !== null) {
			return !error && current >= predictFinish(marks, current) + EXPIRY_DELAY_MINUTES;
		}

		return !values.start && !values.lunchStart && !values.lunchEnd && !values.finish && !pauses.length;
	}

	return {
		issue, TOLERANCE_MINUTES, OVERTIME_WARNING_HOURS,
		getDefaultLunchDuration, getSuggestedLunchReturn, orderPauses, validateNewPause, getJourneyOverview, canExpireJourney
	};
})();
