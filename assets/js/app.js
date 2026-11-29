"use strict";

/** Connects browser events, journey rules, and the saved session. */
(() => {
	const { formatLocalDate, parseTime, formatClock, getDayOffset, getCurrentMinutes } = journeyTime;
	const { getJourneyOverview, getDefaultLunchDuration, getSuggestedLunchReturn, orderPauses,
		validateNewPause, canExpireJourney } = journeyRules;
	const view = journeyView;
	const storage = journeyStorage;
	const REFRESH_INTERVAL_MS = 1000;

	let pauses = [];
	let activeDate = formatLocalDate(new Date());
	let suggestedLunch = false;
	let usesAutomaticLunch = true;

	/**
	 * Reads the settings, retaining an empty override when the break is automatic.
	 * @returns {JourneySettings}
	 */
	function readSettings() {
		const settings = view.readSettings();
		if (usesAutomaticLunch) settings.lunchDuration = "";
		return settings;
	}

	/** Shows the default break in the input after a setting is committed. */
	function showAutomaticLunch() {
		if (!usesAutomaticLunch) return;
		const minutes = getDefaultLunchDuration(parseTime(view.settingsFields.target.value));
		view.settingsFields.lunchDuration.value = minutes === null ? "" : formatClock(minutes);
	}

	/** Recalculates the visible summary from the current marks. */
	function updateSummary() {
		view.renderSummary(getJourneyOverview(readSettings(), view.readValues(), pauses, activeDate, new Date()));
	}

	/** Saves the current session and reports a storage failure in the interface. */
	function saveJourney() {
		try {
			storage.save({
				date: activeDate,
				settings: readSettings(),
				values: view.readValues(),
				pauses,
				suggestedLunch
			});
			view.showStorageProblem(null);
		} catch (error) {
			view.showStorageProblem("write");
			console.error("Falha ao salvar a jornada:", error);
		}
	}

	/**
	 * Restores the session and reports a storage failure in the interface.
	 * @returns {boolean} Whether a saved session was restored.
	 */
	function loadJourney() {
		try {
			const data = storage.load();
			if (!data) return false;

			view.restoreSession(data);
			usesAutomaticLunch = data.settings.lunchDuration === "";
			showAutomaticLunch();
			activeDate = data.date;
			pauses = data.pauses;
			suggestedLunch = data.suggestedLunch;
			return true;
		} catch (error) {
			view.showStorageProblem("read");
			console.error("Falha ao recuperar a jornada:", error);
			return false;
		}
	}

	/** Orders the pauses relative to the journey start and refreshes their inputs. */
	function refreshPauses() {
		const ordered = orderPauses(view.readValues(), pauses);
		pauses = ordered.map(({ pause }) => pause);
		view.renderPauses(ordered, { remove: removePause, edit: editPause, change: changePause });
	}

	/** Clears the marks and the lunch suggestion for a fresh journey. */
	function resetMarks() {
		view.clearMarks();
		pauses = [];
		suggestedLunch = false;
		refreshPauses();
	}

	/**
	 * Clears an expired journey and preserves its settings.
	 * @param {Date} [now] - The current local time.
	 */
	function expireJourney(now = new Date()) {
		const dayOffset = getDayOffset(activeDate, now);
		if (dayOffset <= 0) return;

		const current = getCurrentMinutes(now, dayOffset);
		if (!canExpireJourney(readSettings(), view.readValues(), pauses, current)) return;

		const focusWasOnMark = view.marks.contains(document.activeElement);
		activeDate = formatLocalDate(now);
		resetMarks();
		saveJourney();
		if (view.dialog.open) view.dialog.close();
		view.showExpiryNotice();
		if (focusWasOnMark) view.focusNext();
	}

	/** Suggests a lunch return using the configured duration and lunch start. */
	function suggestLunchReturn() {
		const value = getSuggestedLunchReturn(view.fields.lunchStart.value, readSettings(), suggestedLunch);
		if (value === null) return;
		view.fields.lunchEnd.value = value;
		if (value) suggestedLunch = true;
	}

	/**
	 * Applies a setting and refreshes any automatic lunch return.
	 * @param {InputEvent} event
	 * @param {keyof JourneySettings} name
	 */
	function editSetting(event, name) {
		view.formatTimeInput(event.target);
		if (name === "lunchDuration") usesAutomaticLunch = event.target.value === "";
		else showAutomaticLunch();

		if (suggestedLunch || !view.fields.lunchEnd.value) {
			suggestLunchReturn();
		}

		updateSummary();
		saveJourney();
		view.advanceTimeInput(event);
	}

	/**
	 * Applies a time edit and advances the active input when complete.
	 * @param {InputEvent} event
	 * @param {keyof JourneyValues} name
	 */
	function editField(event, name) {
		const input = event.target;
		const { lunchEnd } = view.fields;
		view.formatTimeInput(input);

		if (name === "lunchEnd") suggestedLunch = false;
		if (name === "lunchStart" && parseTime(input.value) !== null) {
			if (!lunchEnd.value || suggestedLunch) suggestLunchReturn();
			refreshPauses();
		}
		if (name === "start" && parseTime(input.value) !== null) refreshPauses();
		updateSummary();
		saveJourney();
		view.advanceTimeInput(event, suggestedLunch);
	}

	/**
	 * Finalizes a mark after its input loses focus.
	 * @param {keyof JourneyValues} name
	 */
	function changeField(name) {
		if (name === "lunchStart") {
			if (!view.fields.lunchEnd.value || suggestedLunch) suggestLunchReturn();
			refreshPauses();
		} else if (name === "start") {
			refreshPauses();
		}

		updateSummary();
		saveJourney();
	}

	/**
	 * Removes a pause and persists the remaining marks.
	 * @param {Pause} pause
	 */
	function removePause(pause) {
		const index = pauses.indexOf(pause);
		if (index === -1) return;
		pauses.splice(index, 1);
		refreshPauses();
		updateSummary();
		saveJourney();
		view.focusAfterPauseRemoval(pauses[index] ?? pauses[index - 1]);
	}

	/**
	 * Edits a pause and resolves its replacement input after a possible reorder.
	 * @param {InputEvent} event
	 * @param {Pause} pause
	 * @param {"start"|"end"} property
	 */
	function editPause(event, pause, property) {
		const input = event.target;
		view.formatTimeInput(input);
		pause[property] = input.value;
		updateSummary();
		saveJourney();
		view.advanceTimeInput(event, false, () => view.findPauseInput(pause, property));
	}

	/** Reorders the pause rows after a pause input is committed. */
	function changePause() {
		refreshPauses();
		updateSummary();
	}

	/**
	 * Validates and saves a new pause from the dialog.
	 * @param {SubmitEvent} event
	 */
	function submitPause(event) {
		event.preventDefault();
		const pause = { start: view.pauseStart.value, end: view.pauseEnd.value };
		const error = validateNewPause(readSettings(), view.readValues(), pauses, pause);
		if (error) {
			view.showDialogError(error);
			return;
		}

		pauses.push(pause);
		refreshPauses();
		updateSummary();
		saveJourney();
		view.dialog.close();
	}

	/** Handles the manual reset while retaining the settings. */
	function resetJourney() {
		resetMarks();
		activeDate = formatLocalDate(new Date());
		updateSummary();
		saveJourney();
		view.fields.start.focus();
	}

	/**
	 * Reloads the journey when its storage record changes in another tab.
	 * @param {StorageEvent} event
	 */
	function synchronizeJourney(event) {
		if (event.key !== storage.KEY) return;

		if (event.newValue === null) {
			resetMarks();
			activeDate = formatLocalDate(new Date());
		} else {
			loadJourney();
		}
		expireJourney();
		refreshPauses();
		updateSummary();
	}

	for (const [name, input] of Object.entries(view.fields)) {
		input.addEventListener("input", (event) => editField(event, name));
		input.addEventListener("change", () => changeField(name));
	}

	for (const [name, input] of Object.entries(view.settingsFields)) {
		input.addEventListener("input", (event) => editSetting(event, name));
	}
	view.settingsFields.lunchDuration.addEventListener("blur", showAutomaticLunch);

	for (const input of [view.pauseStart, view.pauseEnd]) {
		input.addEventListener("input", (event) => {
			view.formatTimeInput(input);
			view.showDialogError(null);
			view.advanceTimeInput(event);
		});
	}

	view.addPauseButton.addEventListener("click", view.openPauseDialog);
	document.getElementById("cancel-pause").addEventListener("click", () => view.dialog.close());
	document.getElementById("reset").addEventListener("click", resetJourney);
	view.pauseForm.addEventListener("submit", submitPause);
	window.addEventListener("storage", synchronizeJourney);

	view.setSettingsOpen(!loadJourney());
	expireJourney();
	refreshPauses();
	updateSummary();

	setInterval(() => {
		expireJourney();
		updateSummary();
	}, REFRESH_INTERVAL_MS);
})();
