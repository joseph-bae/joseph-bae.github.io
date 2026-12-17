(function () {
  "use strict";

  const storageKey = "maple-grind-sessions-v1";
  const reference = window.MAPLE_REFERENCE || { potionPrices: [], expToNext: [], etcDrops: [] };
  const byId = (id) => document.getElementById(id);

  const elements = {
    form: byId("sessionForm"),
    map: byId("mapName"),
    startTime: byId("startTime"),
    endTime: byId("endTime"),
    startLevel: byId("startLevel"),
    endLevel: byId("endLevel"),
    startExp: byId("startExp"),
    endExp: byId("endExp"),
    levelUpNote: byId("levelUpNote"),
    startMesos: byId("startMesos"),
    endMesos: byId("endMesos"),
    potionRows: byId("potionRows"),
    potionTemplate: byId("potionRowTemplate"),
    dropRows: byId("dropRows"),
    dropTemplate: byId("dropRowTemplate"),
    duration: byId("durationBadge"),
    expTotal: byId("expTotal"),
    expRate: byId("expRate"),
    rawMeso: byId("rawMeso"),
    etcValue: byId("etcValue"),
    potionCost: byId("potionCost"),
    potionUseCaption: byId("potionUseCaption"),
    adjustedMeso: byId("adjustedMeso"),
    adjustedRate: byId("adjustedRate"),
    explainer: byId("resultExplainer"),
    saveSession: byId("saveSession"),
    historyCount: byId("historyCount"),
    historyList: byId("historyList")
  };

  const state = { history: [], customItems: {} };
  let latestCalculation = null;

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (Array.isArray(saved.history)) state.history = saved.history;
      if (saved.customItems && typeof saved.customItems === "object") state.customItems = saved.customItems;
    } catch (error) {
      console.warn("Could not read local session history.", error);
    }
  }

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        history: state.history,
        customItems: state.customItems
      }));
      return true;
    } catch (error) {
      elements.explainer.textContent = "Browser storage is full or unavailable. Export your history before continuing.";
      console.warn("Could not save local session history.", error);
      return false;
    }
  }

  function numeric(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const result = Number(value);
    return Number.isFinite(result) ? result : null;
  }

  function money(value) {
    const rounded = Math.round(value);
    return `${rounded < 0 ? "−" : ""}₥${Math.abs(rounded).toLocaleString()}`;
  }

  function summaryAmount(value) {
    const rounded = Math.round(value);
    return `${rounded < 0 ? "−" : ""}${Math.abs(rounded).toLocaleString()}`;
  }

  function whole(value) {
    return Math.round(value).toLocaleString();
  }

  function expBeforeLevel(level) {
    let total = 0;
    for (let current = 1; current < level; current += 1) total += reference.expToNext[current];
    return total;
  }

  function expAt(level, currentLevelExp) {
    return expBeforeLevel(level) + currentLevelExp;
  }

  function potionPrice(name) {
    return reference.potionPrices.find((item) => item.name.toLowerCase() === name.trim().toLowerCase());
  }

  function attachPicker(input, menu, getItems, onChoose) {
    function render() {
      const query = input.value.trim().toLowerCase();
      const matches = getItems().filter((item) => item.name.toLowerCase().includes(query));
      menu.replaceChildren();
      if (!matches.length) {
        const empty = document.createElement("div");
        empty.className = "picker-empty";
        empty.textContent = "No matches. Enter a custom item and price.";
        menu.appendChild(empty);
      } else {
        matches.forEach((item) => {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "picker-option";
          option.setAttribute("role", "option");
          option.textContent = item.name;
          if (item.npcBuyPrice !== undefined || item.npcSellPrice !== undefined) {
            const price = item.npcBuyPrice ?? item.npcSellPrice;
            const detail = document.createElement("span");
            detail.textContent = price === null ? "Price needed" : `₥${price}`;
            option.appendChild(detail);
          }
          option.addEventListener("click", () => {
            input.value = item.name;
            onChoose(item);
            menu.hidden = true;
          });
          menu.appendChild(option);
        });
      }
      menu.hidden = false;
    }
    input.addEventListener("focus", render);
    input.addEventListener("input", render);
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".item-picker")) menu.hidden = true;
    });
    return render;
  }

  function addPotionRow(data = {}) {
    const row = elements.potionTemplate.content.firstElementChild.cloneNode(true);
    const name = row.querySelector(".potion-name");
    const menu = row.querySelector(".picker-options");
    const price = row.querySelector(".potion-price");
    const start = row.querySelector(".potion-start");
    const end = row.querySelector(".potion-end");
    name.value = data.name || "";
    price.value = data.price === undefined || data.price === null ? "" : String(data.price);
    start.value = data.start === undefined || data.start === null ? "" : String(data.start);
    end.value = data.end === undefined || data.end === null ? "" : String(data.end);
    attachPicker(name, menu, () => reference.potionPrices, (item) => {
      price.value = String(item.npcBuyPrice);
      updatePreview();
    });
    name.addEventListener("change", updatePreview);
    [price, start, end].forEach((input) => input.addEventListener("input", updatePreview));
    row.querySelector(".remove-potion").addEventListener("click", () => { row.remove(); updatePreview(); });
    elements.potionRows.appendChild(row);
    return row;
  }

  function potionEntries() {
    return Array.from(elements.potionRows.querySelectorAll(".potion-row")).map((row) => ({
      name: row.querySelector(".potion-name").value.trim(),
      price: numeric(row.querySelector(".potion-price").value),
      start: numeric(row.querySelector(".potion-start").value) ?? 0,
      end: numeric(row.querySelector(".potion-end").value) ?? 0
    }));
  }

  function itemMap() {
    const all = new Map();
    (reference.etcDrops || []).forEach((item) => all.set(item.name.trim().toLowerCase(), { ...item, custom: false }));
    Object.values(state.customItems).forEach((item) => all.set(item.name.trim().toLowerCase(), { ...item, custom: true }));
    return all;
  }

  function addDropRow(data = {}) {
    const row = elements.dropTemplate.content.firstElementChild.cloneNode(true);
    const nameInput = row.querySelector(".drop-name");
    const quantityInput = row.querySelector(".drop-quantity");
    const priceInput = row.querySelector(".drop-price");
    const menu = row.querySelector(".picker-options");
    nameInput.value = data.name || "";
    quantityInput.value = data.quantity === null || data.quantity === undefined ? "" : String(data.quantity);
    priceInput.value = data.npcPrice === null || data.npcPrice === undefined ? "" : String(data.npcPrice);

    attachPicker(nameInput, menu, () => Array.from(itemMap().values()).sort((a, b) => a.name.localeCompare(b.name)), (found) => {
      priceInput.value = found.npcSellPrice === null ? "" : String(found.npcSellPrice);
      row.dataset.source = found.custom ? "local" : "catalog";
      row.dataset.sourceUrl = found.url || "";
      row.dataset.lastItem = found.name.toLowerCase();
      updateDropTotal(row);
      updatePreview();
    });
    nameInput.addEventListener("input", () => {
      if (row.dataset.lastItem !== nameInput.value.trim().toLowerCase()) {
        row.dataset.lastItem = nameInput.value.trim().toLowerCase();
        priceInput.value = "";
        delete row.dataset.source;
        delete row.dataset.sourceUrl;
      }
      updateDropTotal(row);
      updatePreview();
    });
    [quantityInput, priceInput].forEach((input) => input.addEventListener("input", () => {
      updateDropTotal(row);
      updatePreview();
    }));
    row.querySelector(".remove-drop").addEventListener("click", () => {
      row.remove();
      updatePreview();
    });

    elements.dropRows.appendChild(row);
    if (data.name) {
      row.dataset.lastItem = data.name.trim().toLowerCase();
      updateDropTotal(row);
    }
    return row;
  }

  function dropEntries() {
    return Array.from(elements.dropRows.querySelectorAll(".drop-row")).map((row) => ({
      name: row.querySelector(".drop-name").value.trim(),
      quantity: numeric(row.querySelector(".drop-quantity").value) ?? 0,
      npcPrice: numeric(row.querySelector(".drop-price").value),
      sourceUrl: row.dataset.sourceUrl || ""
    }));
  }

  function updateDropTotal(row) {
    const qty = numeric(row.querySelector(".drop-quantity").value) ?? 0;
    const price = numeric(row.querySelector(".drop-price").value) ?? 0;
    row.querySelector(".drop-value").textContent = money(qty * price);
  }

  function put(id, value) { byId(id).textContent = value; }

  function clearResults(message) {
    latestCalculation = null;
    elements.saveSession.disabled = true;
    elements.duration.textContent = "Enter session details";
    ["expTotal", "expRate", "rawMeso", "etcValue", "potionCost", "adjustedMeso", "adjustedRate"].forEach((id) => put(id, "—"));
    elements.explainer.textContent = message || "Complete the required session values to calculate rates. A session can cross midnight.";
  }

  function readForm() {
    const start = new Date(elements.startTime.value);
    const end = new Date(elements.endTime.value);
    const startLevel = numeric(elements.startLevel.value);
    const endLevel = numeric(elements.endLevel.value);
    const startExp = numeric(elements.startExp.value);
    const endExp = numeric(elements.endExp.value);
    const startMesos = numeric(elements.startMesos.value);
    const endMesos = numeric(elements.endMesos.value);
    const potions = potionEntries();
    const map = elements.map.value.trim() || "Run 1";

    if (!elements.startTime.value || !elements.endTime.value || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return { error: "Enter valid start and end dates and times." };
    if (!(end > start)) return { error: "End date and time must be after the start." };
    if (![startLevel, endLevel, startExp, endExp, startMesos, endMesos].every(Number.isFinite)) return { error: "Enter both EXP and meso readings and start/end levels." };
    if (startLevel < 1 || endLevel < startLevel || startLevel > 100 || endLevel > 100) return { error: "Check the start and end levels (1–100). End level cannot be lower than start level." };
    if ([startExp, endExp, startMesos, endMesos, ...potions.flatMap((item) => [item.start, item.end, item.price].filter((value) => value !== null))].some((value) => value < 0)) return { error: "Counts, EXP, mesos, and prices cannot be negative." };
    if (startLevel < 100 && startExp >= reference.expToNext[startLevel]) return { error: `Starting EXP must be below the ${whole(reference.expToNext[startLevel])} EXP needed to reach level ${startLevel + 1}.` };
    if (endLevel < 100 && endExp >= reference.expToNext[endLevel]) return { error: `Ending EXP must be below the ${whole(reference.expToNext[endLevel])} EXP needed to reach level ${endLevel + 1}.` };
    if (startLevel === endLevel && endExp < startExp) return { error: "EXP went down while the level stayed the same. Check the readings." };

    const expGained = expAt(endLevel, endExp) - expAt(startLevel, startExp);

    const elapsedHours = (end.getTime() - start.getTime()) / 3600000;
    const rows = dropEntries();
    const incompleteDrop = rows.some((item) => item.name && item.quantity > 0 && item.npcPrice === null);
    if (incompleteDrop) return { error: "Enter an NPC sell-back price for every drop with a quantity." };

    const incompletePotion = potions.some((item) => item.name && (item.price === null));
    if (incompletePotion) return { error: "Enter the NPC price for each potion listed." };
    const unnamedPotion = potions.some((item) => !item.name && (item.start > 0 || item.end > 0 || item.price !== null));
    if (unnamedPotion) return { error: "Choose a potion type for every row with a price or inventory count." };
    const potionCost = potions.reduce((sum, item) => sum + (item.start - item.end) * (item.price ?? 0), 0);
    const potionUse = potions.map((item) => ({ ...item, used: item.start - item.end }));
    const etcValue = rows.reduce((sum, item) => sum + item.quantity * (item.npcPrice ?? 0), 0);
    const rawMeso = endMesos - startMesos;
    const adjusted = rawMeso + etcValue - potionCost;

    return {
      map,
      startTime: elements.startTime.value,
      endTime: elements.endTime.value,
      startLevel,
      endLevel,
      startExp,
      endExp,
      expGained,
      elapsedHours,
      startMesos,
      endMesos,
      rawMeso,
      potions: potionUse,
      potionCost,
      etcValue,
      adjusted,
      expPerHour: expGained / elapsedHours,
      adjustedPerHour: adjusted / elapsedHours,
      drops: rows.filter((item) => item.name || item.quantity > 0)
    };
  }

  function updatePreview() {
    elements.potionRows.querySelectorAll(".potion-row").forEach((row) => {
      const start = numeric(row.querySelector(".potion-start").value) ?? 0;
      const end = numeric(row.querySelector(".potion-end").value) ?? 0;
      row.querySelector(".potion-used").textContent = whole(start - end);
    });

    const result = readForm();
    if (result.error) {
      clearResults(result.error);
      return;
    }
    latestCalculation = result;
    elements.saveSession.disabled = false;
    elements.duration.textContent = `${result.elapsedHours.toFixed(2)} hr · ${result.map}`;
    put("expTotal", whole(result.expGained));
    put("expRate", whole(result.expPerHour));
    put("rawMeso", summaryAmount(result.rawMeso));
    put("etcValue", summaryAmount(result.etcValue));
    put("potionCost", summaryAmount(result.potionCost));
    put("adjustedMeso", summaryAmount(result.adjusted));
    put("adjustedRate", `${summaryAmount(result.adjustedPerHour)}/hr`);
    elements.potionUseCaption.textContent = result.potions.filter((item) => item.name).map((item) => `${item.name} ${whole(item.used)}`).join(" · ") || "No potions listed";
    elements.explainer.textContent = `EXP ${whole(result.expGained)} ÷ ${result.elapsedHours.toFixed(2)} hours. Adjusted mesos = ${summaryAmount(result.rawMeso)} raw change + ${summaryAmount(result.etcValue)} ETC − ${summaryAmount(result.potionCost)} potions.`;
  }

  function addCustomDropFacts(session) {
    session.drops.forEach((item) => {
      if (!item.name || item.npcPrice === null) return;
      const key = item.name.trim().toLowerCase();
      state.customItems[key] = {
        name: item.name,
        npcSellPrice: item.npcPrice,
        url: item.sourceUrl || "",
        local: true
      };
    });
  }

  function saveSession() {
    updatePreview();
    if (!latestCalculation) return;
    const session = { ...latestCalculation, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, savedAt: new Date().toISOString() };
    addCustomDropFacts(session);
    state.history.unshift(session);
    const persisted = persist();
    renderHistory();
    elements.explainer.textContent = persisted
      ? "Session saved in this browser. Export a backup from the history controls."
      : "Session added on this page, but browser storage failed. Export history before leaving or reloading.";
  }

  function dateLabel(value) {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  }

  function historyMetric(label, value) {
    const wrapper = document.createElement("div");
    wrapper.className = "history-metric";
    const title = document.createElement("span");
    title.textContent = label;
    const amount = document.createElement("strong");
    amount.textContent = value;
    wrapper.append(title, amount);
    return wrapper;
  }

  function loadSession(session) {
    elements.map.value = session.map;
    elements.startTime.value = session.startTime;
    elements.endTime.value = session.endTime;
    elements.startLevel.value = String(session.startLevel);
    elements.endLevel.value = String(session.endLevel);
    elements.startExp.value = String(session.startExp);
    elements.endExp.value = String(session.endExp);
    elements.startMesos.value = String(session.startMesos);
    elements.endMesos.value = String(session.endMesos);
    elements.potionRows.replaceChildren();
    if (Array.isArray(session.potions)) session.potions.forEach((potion) => addPotionRow(potion));
    else {
      addPotionRow({ name: "Meat", price: session.hpPrice, start: session.hpStart, end: session.hpEnd });
      addPotionRow({ name: "Lemon", price: session.mpPrice, start: session.mpStart, end: session.mpEnd });
    }
    elements.dropRows.replaceChildren();
    (session.drops || []).forEach((drop) => addDropRow(drop));
    if (!session.drops?.length) addDropRow();
    persist();
    updatePreview();
    elements.form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderHistory() {
    elements.historyCount.textContent = `${state.history.length} saved`;
    elements.historyList.replaceChildren();
    if (!state.history.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "Saved sessions will appear here.";
      elements.historyList.appendChild(empty);
      return;
    }

    state.history.forEach((session) => {
      const row = document.createElement("article");
      row.className = "history-entry";
      const map = document.createElement("div");
      map.className = "history-map";
      map.textContent = session.map;
      const date = document.createElement("span");
      date.className = "history-date";
      date.textContent = dateLabel(session.startTime);
      map.appendChild(date);
      row.appendChild(map);
      row.appendChild(historyMetric("DURATION", `${session.elapsedHours.toFixed(2)} hr`));
      row.appendChild(historyMetric("EXP / HR", whole(session.expPerHour)));
      row.appendChild(historyMetric("MESOS / HR", `${money(session.adjustedPerHour)}/hr`));
      row.appendChild(historyMetric("ADJUSTED TOTAL", money(session.adjusted)));
      const actions = document.createElement("div");
      actions.className = "history-entry-actions";
      const load = document.createElement("button");
      load.type = "button";
      load.textContent = "Load";
      load.addEventListener("click", () => loadSession(session));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-session";
      remove.textContent = "Delete";
      remove.addEventListener("click", () => {
        state.history = state.history.filter((item) => item.id !== session.id);
        persist();
        renderHistory();
      });
      actions.append(load, remove);
      row.appendChild(actions);
      elements.historyList.appendChild(row);
    });
  }

  function exportHistory() {
    if (!state.history.length) {
      elements.explainer.textContent = "There are no saved sessions to export yet.";
      return;
    }
    const headings = ["Saved at", "Map", "Start", "End", "Duration hours", "Start level", "End level", "EXP gained", "EXP per hour", "Raw meso change", "ETC NPC value", "Potion cost", "Adjusted mesos", "Adjusted mesos per hour", "Potion net use", "ETC items"];
    const csvCell = (value, userText = false) => {
      let text = String(value ?? "");
      // Prevent spreadsheet apps from treating user-entered text as a formula.
      // A leading tab is Excel-resistant; it remains part of the exported text.
      if (userText && /^[\s\u0000-\u001f]*[=+\-@＝＋－＠\t\r\n]/u.test(text)) text = `\t${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const lines = [headings.map(csvCell).join(",")];
    state.history.forEach((session) => {
      const etc = (session.drops || []).map((item) => `${item.name} x${item.quantity} @ ${item.npcPrice ?? "?"}`).join("; ");
      const potionUse = (session.potions || []).map((item) => `${item.name}: ${item.used}`).join("; ");
      const values = [session.savedAt, session.map, session.startTime, session.endTime, session.elapsedHours, session.startLevel, session.endLevel, session.expGained, session.expPerHour, session.rawMeso, session.etcValue, session.potionCost, session.adjusted, session.adjustedPerHour, potionUse, etc];
      const userTextFields = new Set([1, 14, 15]);
      lines.push(values.map((value, index) => csvCell(value, userTextFields.has(index))).join(","));
    });
    const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "maple-grind-session-history.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function newSession() {
    elements.form.reset();
    elements.potionRows.replaceChildren();
    addPotionRow({ name: "Meat", price: 80 });
    addPotionRow({ name: "Lemon", price: 150 });
    elements.dropRows.replaceChildren();
    addDropRow();
    persist();
    clearResults();
    elements.form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    updatePreview();
    if (!latestCalculation) {
      elements.levelUpNote.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    elements.explainer.textContent = "Results updated. Save this session to add it to your local history.";
  });
  elements.form.addEventListener("input", updatePreview);
  elements.form.addEventListener("change", updatePreview);
  byId("addDrop").addEventListener("click", () => addDropRow());
  elements.saveSession.addEventListener("click", saveSession);
  byId("newSession").addEventListener("click", newSession);
  byId("exportHistory").addEventListener("click", exportHistory);
  byId("addPotion").addEventListener("click", () => addPotionRow());

  readState();
  renderHistory();
  addPotionRow({ name: "Meat", price: 80 });
  addPotionRow({ name: "Lemon", price: 150 });
  addDropRow();
  clearResults();
})();
