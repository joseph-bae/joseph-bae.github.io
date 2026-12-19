(function () {
  "use strict";

  const workbookPath = "../../assets/ProteinReference.xlsx";
  const storageKey = "jbae-protein-price-lab-v1";
  const defaultPillPrice = 0.09;
  const state = {
    standard: [],
    custom: [],
    overrides: {},
    pillPrice: defaultPillPrice,
    useLactaseAdjusted: true,
    sort: "value",
    search: ""
  };

  const elements = {
    sourceStatus: document.getElementById("sourceStatus"),
    importStatus: document.getElementById("importStatus"),
    importFile: document.getElementById("importFile"),
    rows: document.getElementById("comparisonRows"),
    table: document.querySelector(".comparison-table"),
    count: document.getElementById("productCount"),
    recordCount: document.getElementById("recordCount"),
    bestValue: document.getElementById("bestValue"),
    bestLabel: document.getElementById("bestLabel"),
    bestProduct: document.getElementById("bestProduct"),
    formulaNote: document.getElementById("formulaNote"),
    rankingModeHelp: document.getElementById("rankingModeHelp"),
    pillPrice: document.getElementById("pillPrice"),
    modeToggle: document.getElementById("useLactaseRanking"),
    search: document.getElementById("searchProducts"),
    sort: document.getElementById("sortProducts"),
    addRow: document.getElementById("addRowButton"),
    calcProtein: document.getElementById("calcProtein"),
    calcPrice: document.getElementById("calcPrice"),
    calcPills: document.getElementById("calcPills"),
    calcClear: document.getElementById("calcClear"),
    calcBaseValue: document.getElementById("calcBaseValue"),
    calcBaseVsBest: document.getElementById("calcBaseVsBest"),
    calcAdjustedValue: document.getElementById("calcAdjustedValue"),
    calcAdjustedVsBest: document.getElementById("calcAdjustedVsBest"),
    calcLactaseDetail: document.getElementById("calcLactaseDetail")
  };

  const fieldAliases = {
    product: ["product", "brand", "productname", "item", "name"],
    date: ["date", "checked", "pricedate", "datechecked", "dateofprice"],
    vendor: ["vendor", "retailer", "store", "source", "website"],
    cost: ["cost", "price", "totalcost", "packageprice", "containerprice", "pricepaid", "totalprice"],
    servings: ["servings", "numberofservings", "numberservings", "ofservings", "servingspercontainer", "servingsperpackage", "servingcount", "totalservings"],
    protein: ["proteinperserving", "proteinperservingg", "proteinperservingg", "proteinserving", "proteingserving", "proteinperserve", "proteinperportion", "gramsproteinperserving", "gramproteinperserving", "gramsperserving", "gramsproteinperserving", "proteingramsperserving", "gproteinperserving"],
    needsLactase: ["lactaserequired", "requireslactase", "lactaseneeded", "needslactase", "lactase"],
    pillsPerServing: ["pillsperserving", "lactasepillsperserving", "numberofpillsperserving", "pills" ]
  };

  function normalizeHeader(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function rowValue(row, field) {
    const aliases = fieldAliases[field];
    const headers = Object.keys(row);
    const key = headers.find((header) => aliases.includes(normalizeHeader(header)));
    return key === undefined ? null : row[key];
  }

  function numberOrNull(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const parsed = typeof value === "number" ? value : Number(String(value).replace(/[$,\s]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function yesNo(value) {
    return /^(yes|y|true|1|required)$/i.test(String(value ?? "").trim());
  }

  function localDateString(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }

  function normalizeDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return localDateString(value);
    if (typeof value === "number" && Number.isFinite(value) && window.XLSX) {
      const date = XLSX.SSF.parse_date_code(value);
      if (date) return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
    }
    const text = String(value || "").trim();
    if (!text) return "";
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (iso) return `${iso[1]}-${String(iso[2]).padStart(2, "0")}-${String(iso[3]).padStart(2, "0")}`;
    const usDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(text);
    if (usDate) {
      const year = usDate[3].length === 2 ? `20${usDate[3]}` : usDate[3];
      return `${year}-${String(usDate[1]).padStart(2, "0")}-${String(usDate[2]).padStart(2, "0")}`;
    }
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? "" : localDateString(date);
  }

  function makeId(prefix) {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function loadSavedState() {
    let savedPreferences = {};
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      if (Number.isFinite(Number(saved.pillPrice)) && Number(saved.pillPrice) >= 0) state.pillPrice = Number(saved.pillPrice);
      if (saved.overrides && typeof saved.overrides === "object") state.overrides = saved.overrides;
      if (Array.isArray(saved.custom)) state.custom = saved.custom;
      if (typeof saved.useLactaseAdjusted === "boolean") state.useLactaseAdjusted = saved.useLactaseAdjusted;

      // Preserve lactase choices saved by earlier versions of this page.
      if (saved.preferences && typeof saved.preferences === "object") {
        savedPreferences = saved.preferences;
        Object.entries(savedPreferences).forEach(([id, preference]) => {
          state.overrides[id] = {
            ...(state.overrides[id] || {}),
            needsLactase: Boolean(preference.needsLactase),
            pillsPerServing: numberOrNull(preference.pillsPerServing) ?? 4
          };
        });
      }
      state.custom = state.custom.map((record) => ({
        ...record,
        needsLactase: record.needsLactase ?? savedPreferences[record.id]?.needsLactase ?? record.defaultNeedsLactase ?? false,
        pillsPerServing: numberOrNull(record.pillsPerServing) ?? numberOrNull(savedPreferences[record.id]?.pillsPerServing) ?? numberOrNull(record.defaultPillsPerServing) ?? 4,
        cost: numberOrNull(record.cost),
        servings: numberOrNull(record.servings),
        protein: numberOrNull(record.protein)
      }));
    } catch (error) {
      console.warn("Could not read saved protein comparison settings.", error);
    }

    elements.pillPrice.value = state.pillPrice.toFixed(2);
    elements.modeToggle.checked = state.useLactaseAdjusted;
  }

  function saveState() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        pillPrice: state.pillPrice,
        useLactaseAdjusted: state.useLactaseAdjusted,
        overrides: state.overrides,
        custom: state.custom
      }));
    } catch (error) {
      elements.importStatus.textContent = "Browser storage is unavailable; edits may not persist.";
    }
  }

  function formatDate(value) {
    if (!value) return "Date not recorded";
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return value;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(undefined, {
      month: "short", day: "numeric", year: "numeric"
    });
  }

  function money(value) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 4,
      maximumFractionDigits: 4
    }).format(value);
  }

  function perGram(value) {
    return `${money(value)}/g`;
  }

  function normalizeStandardRow(row, index) {
    const product = String(rowValue(row, "product") ?? "").trim();
    const date = normalizeDate(rowValue(row, "date"));
    const vendor = String(rowValue(row, "vendor") ?? "").trim();
    const cost = numberOrNull(rowValue(row, "cost"));
    const servings = numberOrNull(rowValue(row, "servings"));
    const protein = numberOrNull(rowValue(row, "protein"));
    const needsLactase = yesNo(rowValue(row, "needsLactase"));
    const id = `sheet-${index + 2}-${[product, date, vendor, cost, servings, protein].join("|")}`;
    return { id, product, date, vendor, cost, servings, protein, needsLactase, pillsPerServing: 4, personal: false };
  }

  function setStandardRecords(rows) {
    state.standard = rows.map(normalizeStandardRow).filter((record) => record.product || record.vendor || record.cost !== null || record.servings !== null || record.protein !== null);
    const latest = state.standard.map((record) => record.date).filter(Boolean).sort().at(-1);
    elements.sourceStatus.textContent = latest ? `Workbook updated through ${formatDate(latest)}` : "Loaded from comparison workbook";
  }

  async function loadStandardWorkbook() {
    if (!window.XLSX) throw new Error("Spreadsheet reader did not load. Check your internet connection, then reload.");
    const response = await fetch(workbookPath, { cache: "no-cache" });
    if (!response.ok) throw new Error("Could not load assets/ProteinReference.xlsx.");
    const workbook = XLSX.read(await response.arrayBuffer(), { type: "array", cellDates: false });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("The comparison workbook has no worksheet.");
    setStandardRecords(XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true }));
    render();
  }

  function effectiveRecord(record) {
    if (record.personal) return record;
    return { ...record, ...(state.overrides[record.id] || {}) };
  }

  function metrics(record) {
    const valid = Boolean(record.product.trim())
      && Number.isFinite(record.cost) && record.cost > 0
      && Number.isFinite(record.servings) && record.servings > 0
      && Number.isFinite(record.protein) && record.protein > 0;
    if (!valid) return { valid: false, base: Infinity, lactasePerGram: 0, adjusted: Infinity, totalProtein: 0 };
    const base = record.cost / (record.servings * record.protein);
    const lactasePerGram = record.needsLactase
      ? ((numberOrNull(record.pillsPerServing) ?? 4) * state.pillPrice) / record.protein
      : 0;
    return { valid: true, base, lactasePerGram, adjusted: base + lactasePerGram, totalProtein: record.servings * record.protein };
  }

  function rankedValue(computed) {
    return state.useLactaseAdjusted ? computed.adjusted : computed.base;
  }

  function allRecords() {
    return state.standard.map(effectiveRecord).concat(state.custom);
  }

  function updateRecord(record, field, value) {
    if (record.personal) {
      const target = state.custom.find((item) => item.id === record.id);
      if (target) target[field] = value;
    } else {
      state.overrides[record.id] = { ...(state.overrides[record.id] || {}), [field]: value };
    }
    saveState();
    render();
  }

  function editableCell(record, field, label, type, className, placeholder) {
    const cell = document.createElement("td");
    if (field === "product") cell.className = "product-column";
    if (field === "vendor") cell.className = "vendor-column";

    const input = document.createElement("input");
    input.type = type;
    input.className = `cell-input ${className || ""}`.trim();
    input.name = field;
    input.value = record[field] === null || record[field] === undefined ? "" : String(record[field]);
    input.placeholder = placeholder || "Add value";
    input.setAttribute("aria-label", `${label} for ${record.product || "unnamed entry"}`);
    input.dataset.recordId = record.id;
    if (type === "number") {
      input.min = "0";
      input.step = field === "cost" ? "0.01" : "any";
      input.inputMode = "decimal";
    }
    input.addEventListener("change", () => {
      const value = type === "number" ? numberOrNull(input.value) : input.value.trim();
      updateRecord(record, field, value);
    });
    cell.appendChild(input);
    return cell;
  }

  function lactaseCell(record, computed) {
    const cell = document.createElement("td");
    const line = document.createElement("label");
    line.className = "lactase-edit";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(record.needsLactase);
    checkbox.className = "lactase-cell-input";
    checkbox.setAttribute("aria-label", `Requires lactase for ${record.product || "unnamed entry"}`);
    checkbox.addEventListener("change", () => updateRecord(record, "needsLactase", checkbox.checked));
    line.appendChild(checkbox);
    cell.appendChild(line);
    if (computed.valid) {
      const note = document.createElement("span");
      note.className = "lactase-added";
      note.textContent = checkbox.checked ? `+${perGram(computed.lactasePerGram)}` : "No added cost";
      cell.appendChild(note);
    }
    return cell;
  }

  function pillsCell(record) {
    const cell = document.createElement("td");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "any";
    input.className = "cell-input number-input";
    input.value = record.pillsPerServing === null || record.pillsPerServing === undefined ? "" : String(record.pillsPerServing);
    input.disabled = !record.needsLactase;
    input.setAttribute("aria-label", `Lactase pills per serving for ${record.product || "unnamed entry"}`);
    input.addEventListener("change", () => updateRecord(record, "pillsPerServing", numberOrNull(input.value)));
    cell.appendChild(input);
    return cell;
  }

  function vendorDateCell(record) {
    const cell = document.createElement("td");
    cell.className = "vendor-column";

    const vendor = document.createElement("input");
    vendor.type = "text";
    vendor.className = "cell-input vendor-input";
    vendor.value = record.vendor || "";
    vendor.placeholder = "Vendor";
    vendor.setAttribute("aria-label", `Vendor for ${record.product || "unnamed entry"}`);
    vendor.addEventListener("change", () => updateRecord(record, "vendor", vendor.value.trim()));

    const date = document.createElement("input");
    date.type = "date";
    date.className = "cell-input date-input";
    date.value = record.date || "";
    date.setAttribute("aria-label", `Price date for ${record.product || "unnamed entry"}`);
    date.addEventListener("change", () => updateRecord(record, "date", date.value));

    cell.append(vendor, date);
    return cell;
  }

  function calculatedCell(value, meta, className) {
    const cell = document.createElement("td");
    cell.className = className || "";
    const strong = document.createElement("strong");
    strong.textContent = value;
    cell.appendChild(strong);
    if (meta) {
      const detail = document.createElement("span");
      detail.className = "record-meta";
      detail.textContent = meta;
      cell.appendChild(detail);
    }
    return cell;
  }

  function relativeText(value, best) {
    const difference = best > 0 ? Math.max(0, (value / best - 1) * 100) : 0;
    return `${difference < 0.05 ? "" : "+"}${difference.toFixed(1)}% vs best shown`;
  }

  function updateCalcComparison(el, value, best, basisLabel) {
    el.classList.remove("is-better", "is-worse", "is-equal");
    if (best === null || !(best > 0)) {
      el.textContent = "No table reference yet";
      return;
    }
    const difference = (value / best - 1) * 100;
    if (Math.abs(difference) < 0.05) {
      el.textContent = `Same as best ${basisLabel} in table`;
      el.classList.add("is-equal");
    } else if (difference < 0) {
      el.textContent = `${difference.toFixed(1)}% vs best ${basisLabel} in table`;
      el.classList.add("is-better");
    } else {
      el.textContent = `+${difference.toFixed(1)}% vs best ${basisLabel} in table`;
      el.classList.add("is-worse");
    }
  }

  let lastBestBaseAll = null;
  let lastBestAdjustedAll = null;

  function renderQuickCalculator(bestBaseAll = lastBestBaseAll, bestAdjustedAll = lastBestAdjustedAll) {
    if (!elements.calcProtein || !elements.calcPrice || !elements.calcPills) return;
    lastBestBaseAll = bestBaseAll;
    lastBestAdjustedAll = bestAdjustedAll;

    const proteinVal = numberOrNull(elements.calcProtein.value);
    const priceVal = numberOrNull(elements.calcPrice.value);
    const pillsRaw = numberOrNull(elements.calcPills.value);
    const hasAnyInput = Boolean(
      elements.calcProtein.value.trim() ||
      elements.calcPrice.value.trim() ||
      elements.calcPills.value.trim()
    );
    elements.calcClear.hidden = !hasAnyInput;

    const hasValidCore = proteinVal !== null && proteinVal > 0 && priceVal !== null && priceVal >= 0;
    if (!hasValidCore) {
      elements.calcBaseValue.textContent = "—";
      elements.calcAdjustedValue.textContent = "—";
      elements.calcBaseVsBest.classList.remove("is-better", "is-worse", "is-equal");
      elements.calcAdjustedVsBest.classList.remove("is-better", "is-worse", "is-equal");
      elements.calcBaseVsBest.textContent = hasAnyInput ? "Enter positive protein and non-negative price" : "Enter protein and price";
      elements.calcAdjustedVsBest.textContent = "Uses pill price above";
      elements.calcLactaseDetail.textContent = "";
      return;
    }

    const pills = pillsRaw !== null && pillsRaw > 0 ? pillsRaw : 0;
    const base = priceVal / proteinVal;
    const lactaseCost = pills * state.pillPrice;
    const adjusted = (priceVal + lactaseCost) / proteinVal;

    elements.calcBaseValue.textContent = perGram(base);
    elements.calcAdjustedValue.textContent = perGram(adjusted);
    updateCalcComparison(elements.calcBaseVsBest, base, bestBaseAll, "base");
    updateCalcComparison(elements.calcAdjustedVsBest, adjusted, bestAdjustedAll, "adjusted");

    if (pills > 0) {
      const lactasePerGram = lactaseCost / proteinVal;
      elements.calcLactaseDetail.textContent = `+${perGram(lactasePerGram)} (${pills} pill${pills === 1 ? "" : "s"} · $${lactaseCost.toFixed(2)})`;
    } else {
      elements.calcLactaseDetail.textContent = "No lactase pills added";
    }
  }

  function makeRow(record, rank, computed, bestBase, bestAdjusted) {
    const row = document.createElement("tr");
    if (!computed.valid) row.classList.add("incomplete-row");
    const rankCell = document.createElement("td");
    rankCell.className = "rank-cell";
    rankCell.textContent = computed.valid ? String(rank) : "—";
    if (!computed.valid) rankCell.title = "Fill in product, price, servings, and protein to rank this row.";
    row.appendChild(rankCell);
    row.appendChild(editableCell(record, "product", "Product", "text", "", "Product name"));
    row.appendChild(vendorDateCell(record));
    row.appendChild(editableCell(record, "cost", "Package price", "number", "number-input", "Price"));
    row.appendChild(editableCell(record, "servings", "Servings per package", "number", "number-input", "Servings"));
    row.appendChild(editableCell(record, "protein", "Protein grams per serving", "number", "number-input", "Grams"));
    row.appendChild(lactaseCell(record, computed));
    row.appendChild(pillsCell(record));

    const actionCell = document.createElement("td");
    if (record.personal) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-record";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${record.product || "unnamed entry"}`);
      remove.addEventListener("click", () => {
        state.custom = state.custom.filter((item) => item.id !== record.id);
        saveState();
        render();
      });
      actionCell.appendChild(remove);
    }
    row.appendChild(actionCell);

    if (computed.valid) {
      row.appendChild(calculatedCell(perGram(computed.base), relativeText(computed.base, bestBase), "powder-price-column price-column-cell"));
      row.appendChild(calculatedCell(perGram(computed.adjusted), relativeText(computed.adjusted, bestAdjusted), "adjusted-price-column price-column-cell"));
    } else {
      const missing = "Add product, price, servings, and protein";
      row.appendChild(calculatedCell("—", missing, "powder-price-column price-column-cell"));
      row.appendChild(calculatedCell("—", missing, "adjusted-price-column price-column-cell"));
    }
    return row;
  }

  function render() {
    elements.table.classList.toggle("show-adjusted-price", state.useLactaseAdjusted);
    elements.table.classList.toggle("show-powder-price", !state.useLactaseAdjusted);
    const query = state.search.trim().toLowerCase();
    const allDecorated = allRecords().map((record) => ({ record, computed: metrics(record) }));
    const allValid = allDecorated.filter((item) => item.computed.valid);
    const bestBaseAll = allValid.reduce((best, item) => best === null || item.computed.base < best ? item.computed.base : best, null);
    const bestAdjustedAll = allValid.reduce((best, item) => best === null || item.computed.adjusted < best ? item.computed.adjusted : best, null);
    const decorated = allDecorated.filter((item) => `${item.record.product} ${item.record.vendor}`.toLowerCase().includes(query));
    const validShown = decorated.filter((item) => item.computed.valid);
    const bestBase = validShown.reduce((best, item) => best === null || item.computed.base < best ? item.computed.base : best, null);
    const bestAdjusted = validShown.reduce((best, item) => best === null || item.computed.adjusted < best ? item.computed.adjusted : best, null);
    const bestValue = state.useLactaseAdjusted ? bestAdjusted : bestBase;

    decorated.sort((a, b) => {
      if (a.computed.valid !== b.computed.valid) return a.computed.valid ? -1 : 1;
      if (!a.computed.valid) return 0;
      if (state.sort === "date") return (b.record.date || "").localeCompare(a.record.date || "");
      return rankedValue(a.computed) - rankedValue(b.computed);
    });

    elements.rows.replaceChildren();
    if (!decorated.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 11;
      cell.className = "empty-cell";
      cell.textContent = "No products match this search.";
      row.appendChild(cell);
      elements.rows.appendChild(row);
    } else {
      let rank = 0;
      decorated.forEach(({ record, computed }) => {
        if (computed.valid) rank += 1;
        elements.rows.appendChild(makeRow(record, rank, computed, bestBase, bestAdjusted));
      });
    }

    elements.count.textContent = String(allRecords().length);
    elements.recordCount.textContent = `${state.standard.length} from workbook · ${state.custom.length} personal`;
    elements.bestLabel.textContent = state.useLactaseAdjusted ? "BEST LACTASE-ADJUSTED VALUE" : "BEST POWDER-ONLY VALUE";
    elements.rankingModeHelp.textContent = state.useLactaseAdjusted ? "Sort and rank by adjusted cost" : "Sort and rank by powder-only cost";
    elements.formulaNote.textContent = state.useLactaseAdjusted
      ? "Sorted by lactase-adjusted cost. Each price shows its percentage above the best for that same basis."
      : "Sorted by powder-only cost. Each price shows its percentage above the best for that same basis.";
    if (bestValue !== null) {
      const bestItem = decorated.find((item) => item.computed.valid && Math.abs(rankedValue(item.computed) - bestValue) < 1e-12);
      elements.bestValue.textContent = perGram(bestValue);
      elements.bestProduct.textContent = `${bestItem.record.product} · ${state.useLactaseAdjusted ? "including lactase" : "powder only"}`;
    } else {
      elements.bestValue.textContent = "—";
      elements.bestProduct.textContent = query ? "No matching comparisons" : "Fill the required cells to start ranking";
    }

    renderQuickCalculator(bestBaseAll, bestAdjustedAll);
  }

  function fingerprint(record) {
    return [record.product, record.date, record.vendor, record.cost, record.servings, record.protein]
      .map((value) => String(value ?? "").trim().toLowerCase())
      .join("|");
  }

  function normalizeImportedRow(row, index, fileName) {
    const productValue = rowValue(row, "product");
    const vendorValue = rowValue(row, "vendor");
    const dateValue = rowValue(row, "date");
    const costValue = rowValue(row, "cost");
    const servingsValue = rowValue(row, "servings");
    const proteinValue = rowValue(row, "protein");
    const lactaseValue = rowValue(row, "needsLactase");
    const pillsValue = rowValue(row, "pillsPerServing");
    const hasData = [productValue, vendorValue, dateValue, costValue, servingsValue, proteinValue, lactaseValue, pillsValue]
      .some((value) => value !== null && value !== undefined && String(value).trim() !== "");
    if (!hasData) return null;
    return {
      id: makeId(`upload-${index}`),
      product: String(productValue ?? "").trim(),
      date: normalizeDate(dateValue),
      vendor: String(vendorValue ?? "").trim(),
      cost: numberOrNull(costValue),
      servings: numberOrNull(servingsValue),
      protein: numberOrNull(proteinValue),
      needsLactase: yesNo(lactaseValue),
      pillsPerServing: numberOrNull(pillsValue) ?? 4,
      personal: true,
      importSource: fileName
    };
  }

  async function importSpreadsheet() {
    const file = elements.importFile.files && elements.importFile.files[0];
    if (!file) return;
    if (!window.XLSX) {
      elements.importStatus.textContent = "Spreadsheet reader did not load; check your connection and retry.";
      return;
    }

    elements.importStatus.textContent = `Reading ${file.name}…`;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("No worksheet found in that file.");
      const sourceRows = XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true });
      const imported = sourceRows.map((row, index) => normalizeImportedRow(row, index, file.name)).filter(Boolean);
      if (!imported.length) throw new Error("No product rows found. Check that the first row has column headings.");

      // Re-importing the same named file refreshes its local rows without duplicating them.
      state.custom = state.custom.filter((record) => record.importSource !== file.name);
      const known = new Set(allRecords().map(fingerprint));
      const uniqueRows = imported.filter((record) => {
        const key = fingerprint(record);
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
      state.custom.push(...uniqueRows);
      saveState();
      render();
      const skipped = imported.length - uniqueRows.length;
      elements.importStatus.textContent = `${uniqueRows.length} rows imported from ${file.name}${skipped ? ` · ${skipped} duplicate${skipped === 1 ? "" : "s"} skipped` : ""}`;
    } catch (error) {
      elements.importStatus.textContent = error.message || "Could not read that spreadsheet.";
    }
    elements.importFile.value = "";
  }

  function addEntry() {
    const record = {
      id: makeId("personal"),
      product: "",
      date: localDateString(new Date()),
      vendor: "",
      cost: null,
      servings: null,
      protein: null,
      needsLactase: false,
      pillsPerServing: 4,
      personal: true
    };
    state.custom.push(record);
    saveState();
    render();
    const input = elements.rows.querySelector(`input[data-record-id="${record.id}"][name="product"]`);
    if (input) input.focus();
  }

  async function init() {
    loadSavedState();
    elements.pillPrice.addEventListener("change", () => {
      const value = numberOrNull(elements.pillPrice.value);
      if (value === null || value < 0) return;
      state.pillPrice = value;
      saveState();
      render();
    });
    elements.modeToggle.addEventListener("change", () => {
      state.useLactaseAdjusted = elements.modeToggle.checked;
      saveState();
      render();
    });
    elements.search.addEventListener("input", () => {
      state.search = elements.search.value;
      render();
    });
    elements.sort.addEventListener("change", () => {
      state.sort = elements.sort.value;
      render();
    });
    elements.importFile.addEventListener("change", importSpreadsheet);
    elements.addRow.addEventListener("click", addEntry);
    [elements.calcProtein, elements.calcPrice, elements.calcPills].forEach((input) => {
      if (input) input.addEventListener("input", () => renderQuickCalculator());
    });
    if (elements.calcClear) {
      elements.calcClear.addEventListener("click", () => {
        elements.calcProtein.value = "";
        elements.calcPrice.value = "";
        elements.calcPills.value = "";
        renderQuickCalculator();
        elements.calcProtein.focus();
      });
    }

    try {
      await loadStandardWorkbook();
    } catch (error) {
      console.warn(error);
      elements.sourceStatus.textContent = "Shared workbook unavailable";
      elements.importStatus.textContent = "Upload ProteinReference.xlsx or another comparison sheet to add local rows.";
      render();
    }
  }

  init();
})();
