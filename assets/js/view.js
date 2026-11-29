"use strict";

/** Presents the journey, creates pause rows, and manages keyboard focus. */
const journeyView = (() => {
	const { MINUTES_PER_DAY, parseTime, formatClock, formatDuration } = journeyTime;
	const { issue, TOLERANCE_MINUTES, OVERTIME_WARNING_HOURS } = journeyRules;
	const settingsFields = {
		target: document.getElementById("target"),
		lunchDuration: document.getElementById("lunch-duration")
	};
	const fields = {
		start: document.getElementById("start"),
		lunchStart: document.getElementById("lunch-start"),
		lunchEnd: document.getElementById("lunch-end"),
		finish: document.getElementById("finish")
	};
	const marks = document.getElementById("marks");
	const beforeLunch = document.getElementById("before-lunch");
	const afterLunch = document.getElementById("after-lunch");
	const pauseTemplate = document.getElementById("pause-template");
	const addPauseButton = document.getElementById("add-pause");
	const settingsPanel = document.getElementById("goal-panel");
	const settingsValidation = document.getElementById("settings-validation");
	const forecastTime = document.getElementById("forecast-time");
	const forecastDay = document.getElementById("forecast-day");
	const forecastDetail = document.getElementById("forecast-detail");
	const balance = document.getElementById("balance");
	const overtimeWarning = document.getElementById("overtime-warning");
	const validation = document.getElementById("validation");
	const storageMessage = document.getElementById("storage-message");
	const expiryMessage = document.getElementById("expiry-message");
	const dialog = document.getElementById("pause-dialog");
	const pauseForm = document.getElementById("pause-form");
	const pauseStart = document.getElementById("pause-start");
	const pauseEnd = document.getElementById("pause-end");
	const dialogError = document.getElementById("dialog-error");
	const pauseRows = new WeakMap();

	const validationMessages = {
		[issue.INVALID_NEW_PAUSE]: "Informe horários válidos em 24 horas e um retorno posterior à saída.",
		[issue.INVALID_TIMES]: "Informe horários válidos no formato 24 horas, como 13:30.",
		[issue.LUNCH_START_REQUIRED]: "Informe a saída para almoço antes do retorno.",
		[issue.LUNCH_REQUIRED]: "Informe a saída e o retorno do almoço antes da saída final.",
		[issue.INVALID_PAUSE_TIMES]: "Preencha os dois horários válidos de cada pausa adicional no formato 24 horas.",
		[issue.INVALID_BREAK_ORDER]: "O retorno de cada pausa deve ser posterior à saída.",
		[issue.BREAK_OUTSIDE_JOURNEY]: "As marcações devem ocorrer em até 24 horas após a entrada.",
		[issue.BREAK_AFTER_FINISH]: "As pausas devem terminar antes da saída final.",
		[issue.OVERLAPPING_BREAKS]: "As pausas não podem se sobrepor.",
		[issue.INVALID_FINISH]: "A saída final deve ser posterior à entrada inicial.",
		[issue.TARGET_REQUIRED]: "Informe uma meta diária maior que zero, no formato HH:MM.",
		[issue.LUNCH_DURATION_REQUIRED]: "Informe a duração em HH:MM. Use 00:00 apenas para metas de até 4 horas.",
		[issue.START_REQUIRED]: "Informe a entrada inicial."
	};

	/**
	 * Takes a snapshot of the configured durations.
	 * @returns {JourneySettings}
	 */
	function readSettings() {
		return { target: settingsFields.target.value, lunchDuration: settingsFields.lunchDuration.value };
	}

	/**
	 * Takes a snapshot of the current workday marks.
	 * @returns {JourneyValues}
	 */
	function readValues() {
		return Object.fromEntries(Object.entries(fields).map(([name, input]) => [name, input.value]));
	}

	/**
	 * Restores the saved settings and workday marks.
	 * @param {SavedJourney} saved
	 */
	function restoreSession({ settings, values }) {
		settingsFields.target.value = settings.target;
		settingsFields.lunchDuration.value = settings.lunchDuration;
		for (const [name, input] of Object.entries(fields)) {
			input.value = values[name];
		}
	}

	/** Clears workday marks while retaining the configured durations. */
	function clearMarks() {
		for (const input of Object.values(fields)) input.value = "";
	}

	/**
	 * Inserts the time separator without moving the caret past its logical position.
	 * @param {HTMLInputElement} input
	 */
	function formatTimeInput(input) {
		if (!/^\d{3,4}$/.test(input.value)) return;

		const position = input.selectionStart;
		input.value = `${input.value.slice(0, 2)}:${input.value.slice(2)}`;
		if (position !== null) {
			const nextPosition = position > 2 ? position + 1 : position;
			input.setSelectionRange(nextPosition, nextPosition);
		}
	}

	/**
	 * Advances after a complete time is entered, allowing blur handlers to move focus first.
	 * @param {InputEvent} event
	 * @param {boolean} [suggestedLunch=false]
	 * @param {() => HTMLInputElement | undefined} [resolveInput]
	 */
	function advanceTimeInput(event, suggestedLunch = false, resolveInput = () => event.target) {
		const input = event.target;
		const time = parseTime(input.value);
		const isSetting = input === settingsFields.target || input === settingsFields.lunchDuration;
		if (event.isComposing || !event.inputType?.startsWith("insert") || time === null ||
			(isSetting && input.hasAttribute("aria-invalid")) || document.activeElement !== input || input === fields.finish) {
			return;
		}

		if (isSetting) {
			const next = input === settingsFields.target ? settingsFields.lunchDuration : fields.start;
			next.focus();
			if (next === settingsFields.lunchDuration) next.select();
			return;
		}

		const isInDialog = pauseForm.contains(input);
		input.blur();
		if (document.activeElement !== document.body) return;

		if (input === fields.lunchEnd || (input === fields.lunchStart && suggestedLunch && fields.lunchEnd.value)) {
			fields.finish.focus();
			return;
		}

		const container = isInDialog ? pauseForm : marks;
		const inputs = Array.from(container.querySelectorAll("input"));
		const index = inputs.indexOf(resolveInput());
		const next = index < 0 ? null : inputs[index + 1];
		if (next) next.focus();
		else if (isInDialog) pauseForm.querySelector('button[type="submit"]').focus();
	}

	/**
	 * Opens or closes the settings disclosure.
	 * @param {boolean} open
	 */
	function setSettingsOpen(open) {
		settingsPanel.open = open;
	}

	/** Focuses the first incomplete setting or workday input. */
	function focusNext() {
		const invalidSetting = Object.values(settingsFields).find((input) => input.hasAttribute("aria-invalid"));
		if (invalidSetting) {
			setSettingsOpen(true);
			invalidSetting.focus();
			return;
		}

		const inputs = Array.from(marks.querySelectorAll("input"));
		const next = inputs.find((input) => parseTime(input.value) === null) || fields.finish;
		next.focus();
	}

	/**
	 * Creates one pause editor and binds its events once.
	 * @param {Pause} pause
	 * @param {{remove: function(Pause): void, edit: function(InputEvent, Pause, ("start"|"end")): void, change: function(): void}} handlers
	 */
	function createPauseRow(pause, handlers) {
		const row = pauseTemplate.content.firstElementChild.cloneNode(true);
		const removeButton = row.querySelector("button");
		const [start, end] = row.querySelectorAll("input");

		removeButton.addEventListener("click", () => handlers.remove(pause));
		for (const [property, input] of Object.entries({ start, end })) {
			input.value = pause[property];
			input.addEventListener("input", (event) => handlers.edit(event, pause, property));
			input.addEventListener("change", handlers.change);
		}

		const editor = { row, removeButton, start, end };
		pauseRows.set(pause, editor);
		return editor;
	}

	/**
	 * Reorders existing pause editors and removes those no longer in the session.
	 * @param {{pause: Pause, beforeLunch: boolean}[]} ordered
	 * @param {Parameters<typeof createPauseRow>[1]} handlers
	 */
	function renderPauses(ordered, handlers) {
		const groups = new Map([[beforeLunch, []], [afterLunch, []]]);
		ordered.forEach(({ pause, beforeLunch: isBeforeLunch }, index) => {
			const editor = pauseRows.get(pause) ?? createPauseRow(pause, handlers);
			const { row, removeButton, start, end } = editor;
			const number = index + 1;
			setText(row.querySelector("strong"), `Pausa adicional ${number}`);
			removeButton.setAttribute("aria-label", `Remover pausa adicional ${number}`);
			start.setAttribute("aria-label", `Saída da pausa adicional ${number}`);
			end.setAttribute("aria-label", `Retorno da pausa adicional ${number}`);
			groups.get(isBeforeLunch ? beforeLunch : afterLunch).push(row);
		});

		for (const [container, rows] of groups) {
			const expectedRows = new Set(rows);
			for (const row of Array.from(container.children)) {
				if (!expectedRows.has(row)) row.remove();
			}
			rows.forEach((row, index) => {
				const current = container.children[index];
				if (row !== current) container.insertBefore(row, current ?? null);
			});
		}
	}

	/**
	 * Finds an editor input after a pause moves to a different position.
	 * @param {Pause} pause
	 * @param {"start"|"end"} property
	 * @returns {HTMLInputElement|undefined}
	 */
	function findPauseInput(pause, property) {
		return pauseRows.get(pause)?.[property];
	}

	/**
	 * Gives keyboard users a nearby action after removing a pause.
	 * @param {Pause} [pause]
	 */
	function focusAfterPauseRemoval(pause) {
		const button = pauseRows.get(pause)?.removeButton ?? addPauseButton;
		button.focus();
	}

	/**
	 * Describes a clock time's date relative to the current local day.
	 * @param {number} value
	 * @param {number} dayOffset
	 * @returns {string}
	 */
	function formatDaySuffix(value, dayOffset) {
		const days = Math.floor(value / MINUTES_PER_DAY) - dayOffset;
		if (days === 1) return " (dia seguinte)";
		if (days > 1) return ` (+${days} dias)`;
		if (days === -1) return " (dia anterior)";
		if (days < -1) return ` (${days} dias)`;
		return "";
	}

	/**
	 * Displays a clock time with its date when it differs from today.
	 * @param {number} value
	 * @param {number} dayOffset
	 * @returns {string}
	 */
	function formatDayTime(value, dayOffset) {
		return formatClock(value) + formatDaySuffix(value, dayOffset);
	}

	/**
	 * Describes the balance for a recorded finish or a finish right now.
	 * @param {JourneySummary} summary
	 * @param {number|null} finish
	 * @param {number} current
	 * @returns {string}
	 */
	function formatBalance(summary, finish, current) {
		if (summary.isBeforeStart) return "O saldo estará disponível após a entrada inicial.";

		const prefix = finish === null ? `Se sair agora (${formatClock(current)}), ` : "Com a saída informada, ";
		if (summary.withinTolerance) return `${prefix}você está dentro da tolerância de ${TOLERANCE_MINUTES} minutos.`;
		if (summary.difference === 0) return `${prefix}você não adiciona nem deve horas ao banco de horas.`;

		const amount = formatDuration(summary.difference);
		return summary.difference > 0
			? `${prefix}você adiciona ${amount} ao banco de horas.`
			: `${prefix}você fica devendo ${amount} ao banco de horas.`;
	}

	/**
	 * Updates visible text only when it changes to avoid repeated live announcements.
	 * @param {HTMLElement} element
	 * @param {string} text
	 */
	function setText(element, text) {
		if (element.textContent !== text) element.textContent = text;
	}

	/**
	 * Updates the input error state without rewriting unchanged attributes.
	 * @param {HTMLInputElement} input
	 * @param {boolean} [invalid]
	 */
	function markInvalidTime(input, invalid = Boolean(input.value) && parseTime(input.value) === null) {
		if (invalid === input.hasAttribute("aria-invalid")) return;
		if (invalid) input.setAttribute("aria-invalid", "true");
		else input.removeAttribute("aria-invalid");
	}

	/**
	 * Renders the target, validation state, forecast, and balance.
	 * @param {ReturnType<typeof journeyRules.getJourneyOverview>} overview
	 */
	function renderSummary({ marks: normalized, error, summary, current, dayOffset }) {
		const settingsError = error === issue.TARGET_REQUIRED || error === issue.LUNCH_DURATION_REQUIRED;
		markInvalidTime(settingsFields.target, !normalized.target);
		markInvalidTime(settingsFields.lunchDuration, normalized.lunchDuration === null && Boolean(settingsFields.lunchDuration.value));
		for (const input of marks.querySelectorAll("input")) markInvalidTime(input);
		setText(settingsValidation, settingsError ? validationMessages[error] : "");
		setText(validation, settingsError ? "" : (validationMessages[error] ?? ""));
		setText(overtimeWarning, summary?.hasOvertimeWarning
			? `A jornada ultrapassa ${OVERTIME_WARNING_HOURS} horas extras. Confira as regras aplicáveis ao seu caso junto ao RH da sua empresa.`
			: "");

		if (!summary) {
			setText(forecastTime, "--:--");
			setText(forecastDay, "");
			if (settingsError) {
				setText(forecastDetail, "Confira as configurações para calcular a previsão.");
			} else {
				setText(forecastDetail, error
					? "Corrija os horários para calcular a previsão."
					: "Informe a entrada inicial para calcular a previsão.");
			}
			setText(balance, error
				? "O saldo não pode ser calculado com esses dados."
				: "Informe a entrada inicial para acompanhar o saldo.");
			return;
		}

		const earliest = formatDayTime(summary.predicted - TOLERANCE_MINUTES, dayOffset);
		const latest = formatDayTime(summary.predicted + TOLERANCE_MINUTES, dayOffset);
		const lunchNote = normalized.lunch.start === null && normalized.lunchDuration > 0
			? ` Considera ${formatDuration(normalized.lunchDuration)} de almoço.`
			: "";

		setText(forecastTime, formatClock(summary.predicted));
		setText(forecastDay, formatDaySuffix(summary.predicted, dayOffset));
		setText(forecastDetail, `Faixa com tolerância: ${earliest} a ${latest}.${lunchNote}`);
		setText(balance, formatBalance(summary, normalized.finish, current));
	}

	/**
	 * Displays the last storage failure, if any.
	 * @param {"read"|"write"|null} operation
	 */
	function showStorageProblem(operation) {
		const messages = {
			read: "Não foi possível recuperar os horários salvos. Confira os dados antes de continuar.",
			write: "Não foi possível salvar os dados neste navegador. Os horários podem ser perdidos ao fechar a página."
		};
		setText(storageMessage, messages[operation] ?? "");
	}

	/** Explains why the previous journey was cleared. */
	function showExpiryNotice() {
		setText(expiryMessage, "As marcações da jornada anterior foram limpas. As configurações foram mantidas.");
	}

	/**
	 * Displays a validation message for the pause dialog.
	 * @param {string|null} error
	 */
	function showDialogError(error) {
		setText(dialogError, validationMessages[error] ?? "");
		for (const input of [pauseStart, pauseEnd]) markInvalidTime(input);
	}

	/** Opens a fresh pause form and focuses its first input. */
	function openPauseDialog() {
		pauseForm.reset();
		showDialogError(null);
		dialog.showModal();
		pauseStart.focus();
	}

	return {
		fields, settingsFields, marks, dialog, pauseForm, pauseStart, pauseEnd, addPauseButton,
		readSettings, readValues, restoreSession, clearMarks, formatTimeInput, advanceTimeInput, setSettingsOpen, focusNext,
		renderPauses, findPauseInput, focusAfterPauseRemoval, renderSummary, openPauseDialog,
		showStorageProblem, showExpiryNotice, showDialogError
	};
})();
