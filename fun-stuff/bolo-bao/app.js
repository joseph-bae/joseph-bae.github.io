(function () {
  "use strict";

  const config = window.BOLO_BAO_CONFIG || {};
  const csvUrl = String(config.csvUrl || "").trim();
  const imagesDir = String(config.imagesDir || "images/").trim();

  const state = {
    entries: [],
    search: "",
    city: "",
    variant: "",
    sort: "score",
    loading: false,
    error: ""
  };

  const elements = {
    count: document.getElementById("rankingCount"),
    status: document.getElementById("syncStatus"),
    controls: document.getElementById("rankingControls"),
    search: document.getElementById("searchEntries"),
    cityWrap: document.getElementById("cityFilterWrap"),
    city: document.getElementById("filterCity"),
    variantWrap: document.getElementById("variantFilterWrap"),
    variant: document.getElementById("filterVariant"),
    sort: document.getElementById("sortEntries"),
    refresh: document.getElementById("refreshButton"),
    list: document.getElementById("rankingList"),
    wishlistCard: document.getElementById("wishlistCard"),
    wishlistCount: document.getElementById("wishlistCount"),
    wishlistList: document.getElementById("wishlistList")
  };

  const fieldAliases = {
    name: ["name", "bakery", "shop", "place", "store", "spot", "title"],
    address: ["address", "street", "location", "streetaddress"],
    neighborhood: ["neighborhood", "neighbourhood", "area", "district"],
    city: ["city", "town", "region"],
    variant: ["variant", "type", "style", "kind", "bun", "flavor", "flavour"],
    cost: ["cost", "price", "amount"],
    dateVisited: ["datevisited", "date", "visited", "visitdate", "dateofvisit"],
    score: ["score", "rating", "overall", "overallscore", "stars", "totalscore"],
    crust: ["crust", "top", "topping", "scorecrust", "crustscore"],
    bun: ["bun", "bread", "interior", "texture", "scorebun", "bunscore"],
    value: ["value", "scorevalue", "valuescore"],
    comments: ["comments", "comment", "notes", "note", "review", "tastingnotes", "thoughts"],
    image: ["image", "photo", "img", "imagepath", "imageurl", "photourl", "picture", "filename"],
    mapsUrl: ["mapsurl", "googlemaps", "maplink", "mapurl", "maps", "googlemapsurl", "link"],
    status: ["status", "list", "state", "category"]
  };

  function normalizeHeader(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const next = text[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\r" && next === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
        i += 1;
      } else if (ch === "\n" || ch === "\r") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows.filter((cells) => cells.some((cell) => String(cell || "").trim() !== ""));
  }

  function buildHeaderMap(headerRow) {
    const normalized = headerRow.map((h) => normalizeHeader(h.replace(/^\uFEFF/, "")));
    const map = {};
    Object.keys(fieldAliases).forEach((field) => {
      const aliases = fieldAliases[field];
      const index = normalized.findIndex((h) => aliases.includes(h));
      map[field] = index;
    });
    return map;
  }

  function cellText(row, index) {
    if (index < 0 || index >= row.length) return "";
    return String(row[index] || "").trim();
  }

  function parseScore(value) {
    const cleaned = String(value || "").replace(/\/\s*5\s*$/i, "").trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(5, num));
  }

  function formatScore(num) {
    if (num === null || num === undefined) return "";
    return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, "");
  }

  function parseCostNumeric(value) {
    const text = String(value || "").trim();
    if (!text) return null;
    const match = text.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;
    const num = Number(match[0]);
    return Number.isFinite(num) ? num : null;
  }

  function formatCostDisplay(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      const num = Number(text);
      return Number.isFinite(num) ? `$${num.toFixed(2)}` : text;
    }
    return text;
  }

  function parseDateValue(value) {
    const text = String(value || "").trim();
    if (!text) return 0;
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    if (iso) {
      return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
    }
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function formatDateDisplay(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    const ts = parseDateValue(text);
    if (!ts) return text;
    return new Date(ts).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric"
    });
  }

  function isSafeHttpUrl(url) {
    return /^https?:\/\//i.test(url);
  }

  function resolveImageUrl(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (isSafeHttpUrl(text)) return text;
    if (text.startsWith("/") || text.startsWith("./") || text.startsWith("../")) return text;
    const prefix = imagesDir && !imagesDir.endsWith("/") ? `${imagesDir}/` : imagesDir;
    return `${prefix}${encodeURI(text)}`;
  }

  function resolveMapsUrl(entry) {
    if (entry.mapsUrl && isSafeHttpUrl(entry.mapsUrl)) return entry.mapsUrl;
    const queryParts = [entry.name, entry.address, entry.neighborhood, entry.city].filter(Boolean);
    if (queryParts.length === 0) return "";
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParts.join(", "))}`;
  }

  function isWishlistStatus(status) {
    const normalized = String(status || "").toLowerCase().trim();
    return /^(want\s*to\s*try|wishlist|to\s*try|queued|queue|next|saved|unrated|todo|to-do)$/.test(normalized);
  }

  function normalizeSheetUrl(rawUrl) {
    const url = new URL(rawUrl, window.location.href);
    if (url.hostname === "docs.google.com" && /\/pubhtml$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/pubhtml$/i, "/pub");
      if (!url.searchParams.has("output")) url.searchParams.set("output", "csv");
    }
    return url;
  }

  function parseEntries(csvText) {
    if (/^\s*<!doctype html/i.test(csvText) || /^\s*<html/i.test(csvText)) {
      throw new Error("The Google Sheets URL returned a web page instead of CSV. Make sure it ends with /pub?output=csv.");
    }
    const rows = parseCsv(csvText);
    if (rows.length < 2) return [];
    const map = buildHeaderMap(rows[0]);
    if (map.name < 0) {
      throw new Error("Could not find a 'name' column in the spreadsheet.");
    }

    return rows
      .slice(1)
      .map((row) => {
        const name = cellText(row, map.name);
        if (!name) return null;

        const score = parseScore(cellText(row, map.score));
        const status = cellText(row, map.status);
        const rawCost = cellText(row, map.cost);
        const rawDate = cellText(row, map.dateVisited);

        const entry = {
          name,
          address: cellText(row, map.address),
          neighborhood: cellText(row, map.neighborhood),
          city: cellText(row, map.city),
          variant: cellText(row, map.variant),
          costDisplay: formatCostDisplay(rawCost),
          costNum: parseCostNumeric(rawCost),
          dateDisplay: formatDateDisplay(rawDate),
          dateTs: parseDateValue(rawDate),
          score,
          crust: parseScore(cellText(row, map.crust)),
          bun: parseScore(cellText(row, map.bun)),
          value: parseScore(cellText(row, map.value)),
          comments: cellText(row, map.comments),
          imageUrl: resolveImageUrl(cellText(row, map.image)),
          mapsUrl: cellText(row, map.mapsUrl),
          status,
          isWishlist: isWishlistStatus(status) || score === null
        };

        entry.resolvedMapsUrl = resolveMapsUrl(entry);
        return entry;
      })
      .filter(Boolean);
  }

  function populateFilterOptions(entries) {
    const cities = Array.from(new Set(entries.map((e) => e.city).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
    const variants = Array.from(new Set(entries.map((e) => e.variant).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );

    if (elements.city && elements.cityWrap) {
      const prev = state.city;
      elements.city.innerHTML = `<option value="">All cities</option>` +
        cities.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
      elements.city.value = cities.includes(prev) ? prev : "";
      state.city = elements.city.value;
      elements.cityWrap.hidden = cities.length <= 1;
    }

    if (elements.variant && elements.variantWrap) {
      const prev = state.variant;
      elements.variant.innerHTML = `<option value="">All variants</option>` +
        variants.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
      elements.variant.value = variants.includes(prev) ? prev : "";
      state.variant = elements.variant.value;
      elements.variantWrap.hidden = variants.length <= 1;
    }
  }

  function matchesFilters(entry) {
    if (state.city && entry.city !== state.city) return false;
    if (state.variant && entry.variant !== state.variant) return false;
    if (state.search) {
      const haystack = [
        entry.name,
        entry.address,
        entry.neighborhood,
        entry.city,
        entry.variant,
        entry.comments
      ].join(" ").toLowerCase();
      if (!haystack.includes(state.search)) return false;
    }
    return true;
  }

  function sortRanked(entries) {
    const copy = entries.slice();
    copy.sort((a, b) => {
      if (state.sort === "cost") {
        const ac = a.costNum === null ? Infinity : a.costNum;
        const bc = b.costNum === null ? Infinity : b.costNum;
        if (ac !== bc) return ac - bc;
        return (b.score ?? -1) - (a.score ?? -1);
      }
      if (state.sort === "recent") {
        if (b.dateTs !== a.dateTs) return b.dateTs - a.dateTs;
        return (b.score ?? -1) - (a.score ?? -1);
      }
      if (state.sort === "name") {
        return a.name.localeCompare(b.name);
      }
      // Default: highest score first, then most recent, then name
      if ((b.score ?? -1) !== (a.score ?? -1)) return (b.score ?? -1) - (a.score ?? -1);
      if (b.dateTs !== a.dateTs) return b.dateTs - a.dateTs;
      return a.name.localeCompare(b.name);
    });
    return copy;
  }

  function renderSubScores(entry) {
    const items = [
      entry.crust !== null ? `Crust ${formatScore(entry.crust)}` : "",
      entry.bun !== null ? `Bun ${formatScore(entry.bun)}` : "",
      entry.value !== null ? `Value ${formatScore(entry.value)}` : ""
    ].filter(Boolean);

    if (items.length === 0) return "";
    return `<div class="sub-scores">${items.map((item) => `<span class="sub-score">${escapeHtml(item)}</span>`).join("")}</div>`;
  }

  function renderLocationLine(entry) {
    const areaParts = [entry.neighborhood, entry.city].filter(Boolean);
    const meta = [];
    if (areaParts.length > 0) meta.push(escapeHtml(areaParts.join(", ")));
    if (entry.address) {
      if (entry.resolvedMapsUrl) {
        meta.push(
          `<a class="meta-link" href="${escapeHtml(entry.resolvedMapsUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.address)}</a>`
        );
      } else {
        meta.push(escapeHtml(entry.address));
      }
    } else if (entry.resolvedMapsUrl) {
      meta.push(
        `<a class="meta-link" href="${escapeHtml(entry.resolvedMapsUrl)}" target="_blank" rel="noopener noreferrer">Map</a>`
      );
    }
    if (entry.costDisplay) meta.push(`<span class="meta-cost">${escapeHtml(entry.costDisplay)}</span>`);
    if (entry.dateDisplay) meta.push(escapeHtml(entry.dateDisplay));

    if (meta.length === 0) return "";
    return `<div class="bao-meta">${meta.join('<span class="meta-dot" aria-hidden="true">&middot;</span>')}</div>`;
  }

  function renderThumb(entry) {
    if (!entry.imageUrl) {
      return `<div class="bao-thumb bao-thumb--placeholder" aria-hidden="true"><span class="bao-mark">包</span></div>`;
    }
    return `
      <div class="bao-thumb">
        <img src="${escapeHtml(entry.imageUrl)}" alt="${escapeHtml(entry.name)} bolo bao" loading="lazy" data-fallback="true">
        <span class="bao-mark" aria-hidden="true" hidden>包</span>
      </div>`;
  }

  function renderRankedCard(entry, rank) {
    const scorePct = entry.score !== null ? Math.round((entry.score / 5) * 100) : 0;
    const rankClass = rank <= 3 ? ` rank-badge--top rank-badge--${rank}` : "";
    const variantChip = entry.variant ? `<span class="variant-chip">${escapeHtml(entry.variant)}</span>` : "";

    return `
      <article class="bao-entry">
        <div class="rank-badge${rankClass}" aria-label="Rank ${rank}">#${rank}</div>
        ${renderThumb(entry)}
        <div class="bao-body">
          <div class="bao-header">
            <div class="bao-title-group">
              <h3>${escapeHtml(entry.name)}</h3>
              ${variantChip}
            </div>
            <div class="bao-score" aria-label="Score ${formatScore(entry.score)} out of 5">
              <div class="score-value">${escapeHtml(formatScore(entry.score))}<span>/5</span></div>
              <div class="score-bar" aria-hidden="true"><div class="score-fill" style="width:${scorePct}%"></div></div>
            </div>
          </div>
          ${renderLocationLine(entry)}
          ${renderSubScores(entry)}
          ${entry.comments ? `<p class="bao-comments">${escapeHtml(entry.comments)}</p>` : ""}
        </div>
      </article>`;
  }

  function renderWishlistCard(entry) {
    const variantChip = entry.variant ? `<span class="variant-chip">${escapeHtml(entry.variant)}</span>` : "";
    return `
      <article class="wishlist-entry">
        <div class="wishlist-body">
          <div class="bao-title-group">
            <h3>${escapeHtml(entry.name)}</h3>
            ${variantChip}
          </div>
          ${renderLocationLine(entry)}
          ${entry.comments ? `<p class="bao-comments">${escapeHtml(entry.comments)}</p>` : ""}
        </div>
      </article>`;
  }

  function wireImageFallbacks(container) {
    container.querySelectorAll('img[data-fallback="true"]').forEach((img) => {
      img.addEventListener("error", () => {
        img.hidden = true;
        const parent = img.parentElement;
        if (parent) {
          parent.classList.add("bao-thumb--placeholder");
          const mark = parent.querySelector(".bao-mark");
          if (mark) mark.hidden = false;
        }
      });
    });
  }

  function renderEmptyState(title, bodyHtml) {
    return `
      <div class="empty-state">
        <span class="bao-mark" aria-hidden="true">包</span>
        <h3>${escapeHtml(title)}</h3>
        <p>${bodyHtml}</p>
      </div>`;
  }

  function render() {
    if (!elements.list || !elements.count) return;

    if (!csvUrl) {
      elements.count.textContent = "0 ranked";
      if (elements.controls) elements.controls.hidden = true;
      if (elements.wishlistCard) elements.wishlistCard.hidden = true;
      elements.list.innerHTML = renderEmptyState(
        "The first ranking is on its way.",
        "Shop visits and tasting notes will show up here as the list grows."
      );
      if (elements.status) elements.status.textContent = "Connect a Google Sheet CSV URL in fun-stuff/bolo-bao/sheet-config.js to populate entries.";
      return;
    }

    if (state.loading && state.entries.length === 0) {
      elements.count.textContent = "Loading...";
      if (elements.controls) elements.controls.hidden = true;
      if (elements.wishlistCard) elements.wishlistCard.hidden = true;
      elements.list.innerHTML = renderEmptyState("Loading rankings...", "Pulling the latest entries from Google Sheets.");
      return;
    }

    if (state.error && state.entries.length === 0) {
      elements.count.textContent = "Unavailable";
      if (elements.controls) elements.controls.hidden = true;
      if (elements.wishlistCard) elements.wishlistCard.hidden = true;
      elements.list.innerHTML = renderEmptyState("Couldn't load the sheet.", escapeHtml(state.error));
      return;
    }

    const allRanked = state.entries.filter((e) => !e.isWishlist);
    const allWishlist = state.entries.filter((e) => e.isWishlist);

    if (elements.controls) elements.controls.hidden = state.entries.length === 0;

    // Assign stable leaderboard ranks by overall score before filtering
    const byScore = allRanked.slice().sort((a, b) => {
      if ((b.score ?? -1) !== (a.score ?? -1)) return (b.score ?? -1) - (a.score ?? -1);
      if (b.dateTs !== a.dateTs) return b.dateTs - a.dateTs;
      return a.name.localeCompare(b.name);
    });
    const rankMap = new Map();
    byScore.forEach((entry, index) => rankMap.set(entry, index + 1));

    const filteredRanked = sortRanked(allRanked.filter(matchesFilters));
    const filteredWishlist = allWishlist.filter(matchesFilters);

    elements.count.textContent = `${allRanked.length} ranked`;

    if (allRanked.length === 0) {
      elements.list.innerHTML = renderEmptyState(
        "The first ranking is on its way.",
        "Add a row with a score to the spreadsheet and it will appear here."
      );
    } else if (filteredRanked.length === 0) {
      elements.list.innerHTML = renderEmptyState(
        "No matching spots.",
        "Try clearing the search or filter to see the full leaderboard."
      );
    } else {
      elements.list.innerHTML = filteredRanked
        .map((entry) => renderRankedCard(entry, rankMap.get(entry) || 1))
        .join("");
      wireImageFallbacks(elements.list);
    }

    if (elements.wishlistCard && elements.wishlistList && elements.wishlistCount) {
      if (filteredWishlist.length === 0) {
        elements.wishlistCard.hidden = true;
      } else {
        elements.wishlistCard.hidden = false;
        elements.wishlistCount.textContent = `${filteredWishlist.length} saved`;
        elements.wishlistList.innerHTML = filteredWishlist.map(renderWishlistCard).join("");
      }
    }
  }

  async function loadSheet() {
    if (!csvUrl) {
      render();
      return;
    }

    state.loading = true;
    state.error = "";
    if (elements.refresh) {
      elements.refresh.disabled = true;
      elements.refresh.classList.add("is-loading");
    }
    if (elements.status) elements.status.textContent = "Syncing with Google Sheets...";
    render();

    try {
      const freshUrl = normalizeSheetUrl(csvUrl);
      freshUrl.searchParams.set("_t", String(Date.now()));
      const response = await fetch(freshUrl.toString(), {
        cache: "no-store",
        headers: { accept: "text/csv,text/plain,*/*" }
      });
      if (!response.ok) throw new Error(`Request failed (${response.status}).`);
      const text = await response.text();
      state.entries = parseEntries(text);
      populateFilterOptions(state.entries);
      if (elements.status) {
        const now = new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        elements.status.textContent = `Synced from Google Sheets at ${now}`;
      }
    } catch (err) {
      state.error = err && err.message ? err.message : "Failed to fetch the spreadsheet.";
      if (elements.status) elements.status.textContent = state.error;
    } finally {
      state.loading = false;
      if (elements.refresh) {
        elements.refresh.disabled = false;
        elements.refresh.classList.remove("is-loading");
      }
      render();
    }
  }

  if (elements.search) {
    elements.search.addEventListener("input", (e) => {
      state.search = String(e.target.value || "").trim().toLowerCase();
      render();
    });
  }
  if (elements.city) {
    elements.city.addEventListener("change", (e) => {
      state.city = String(e.target.value || "");
      render();
    });
  }
  if (elements.variant) {
    elements.variant.addEventListener("change", (e) => {
      state.variant = String(e.target.value || "");
      render();
    });
  }
  if (elements.sort) {
    elements.sort.addEventListener("change", (e) => {
      state.sort = String(e.target.value || "score");
      render();
    });
  }
  if (elements.refresh) {
    elements.refresh.addEventListener("click", loadSheet);
  }

  loadSheet();
})();
