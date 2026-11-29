"use strict";

/**
 * @typedef {Object} SavedJourney
 * @property {string} date
 * @property {JourneySettings} settings
 * @property {JourneyValues} values
 * @property {Pause[]} pauses
 * @property {boolean} suggestedLunch
 */

/** Reads and writes the journey and its settings in browser storage. */
const journeyStorage = (() => {
	const KEY = "calculadora-jornada";

	/**
	 * Reads and validates the saved journey and settings.
	 * @returns {SavedJourney|null}
	 * @throws {Error} If storage cannot be read or the record is invalid.
	 */
	function load() {
		const saved = localStorage.getItem(KEY);
		if (!saved) return null;

		const data = JSON.parse(saved);
		const { date, settings, values, pauses, suggestedLunch } = data ?? {};
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
			typeof settings?.target !== "string" || typeof settings?.lunchDuration !== "string" ||
			!["start", "lunchStart", "lunchEnd", "finish"].every((name) => typeof values?.[name] === "string") ||
			!Array.isArray(pauses) ||
			!pauses.every((pause) => typeof pause?.start === "string" && typeof pause?.end === "string") ||
			typeof suggestedLunch !== "boolean") {
			throw new Error("Dados salvos em formato inválido");
		}

		return data;
	}

	/**
	 * Persists the settings and workday marks in one record.
	 * @param {SavedJourney} data
	 * @throws {Error} If storage cannot be written.
	 */
	function save(data) {
		localStorage.setItem(KEY, JSON.stringify(data));
	}

	return { KEY, load, save };
})();
