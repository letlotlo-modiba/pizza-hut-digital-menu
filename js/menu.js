// --- State ---
let menuData = null;
let activeCategory = "all";
let activeFilter = null;
let searchQuery = "";
let selectedSizes = {}; // { itemId: sizeLabel }

const TAG_LABELS = {
  popular: "Popular",
  deal: "Deal",
  spicy: "Spicy",
  vegetarian: "Vegetarian",
};

// --- DOM refs ---
const menuGrid = document.getElementById("menu-grid");
const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");
const noResults = document.getElementById("no-results");
const resetFilterBtn = document.getElementById("reset-filters");
const openBadge = document.getElementById("open-badge");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// --- Open/Closed Badge ---
function updateOpenStatus() {
  const options = {
    timeZone: "Africa/Johannesburg",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  const now = new Date();
  const localeTime = new Intl.DateTimeFormat("en-ZA", options).format(now);
  const [hours, minutes] = localeTime.split(":").map(Number);
  const currentTime = hours * 60 + minutes;

  // Hours: 10:00 - 21:00
  const openTime = 10 * 60;
  const closeTime = 21 * 60;

  if (currentTime >= openTime && currentTime < closeTime) {
    openBadge.className = "open-badge open";
    openBadge.innerHTML =
      '<span class="open-dot"></span><span class="open-text">Open now</span>';
  } else {
    openBadge.className = "open-badge closed";
    openBadge.innerHTML =
      '<span class="open-dot"></span><span class="open-text">Closed</span>';
  }
}

updateOpenStatus();
setInterval(updateOpenStatus, 60000); // refresh every minute

// --- Load Menu Data ---
async function loadMenu() {
  try {
    const res = await fetch("data/menu.json");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    menuData = await res.json();
    renderCategoryCounts();
    renderMenu();
  } catch (err) {
    console.error("Failed to load menu:", err);
    menuGrid.innerHTML =
      '<p style="text-align:center;padding:32px;">Failed to load menu. Please refresh.</p>';
  }
}

// --- Category Counts ---
function renderCategoryCounts() {
  if (!menuData) return;
  const pills = document.querySelectorAll(".cat-pill");
  pills.forEach((pill) => {
    const cat = pill.dataset.cat;
    const countEl = pill.querySelector(".cat-count");
    if (!countEl) return;
    if (cat === "all") {
      countEl.textContent = `(${menuData.items.length})`;
    } else {
      const count = menuData.items.filter((i) => i.categoryId === cat).length;
      countEl.textContent = `(${count})`;
    }
  });
}

// --- Filter & Search Logic ---
function getFilteredItems() {
  if (!menuData) return [];

  let items = menuData.items;

  // Category filter
  if (activeCategory !== "all") {
    items = items.filter((i) => i.categoryId === activeCategory);
  }

  // Tag / dietary filter
  if (activeFilter) {
    items = items.filter(
      (i) => i.dietary?.includes(activeFilter) || i.tags?.includes(activeFilter)
    );
  }

  // Search filter
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    items = items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q)
    );
  }

  return items;
}

// --- Render Tags ---
function renderItemTags(item) {
  const uniqueTags = Array.from(
    new Set([...(item.dietary || []), ...(item.tags || [])])
  );
  return uniqueTags
    .filter((tag) => TAG_LABELS[tag])
    .map(
      (tag) =>
        `<span class="tag tag-${escapeHtml(tag)}">${escapeHtml(TAG_LABELS[tag])}</span>`
    )
    .join("");
}

// --- Render Size Selector ---
function renderItemSizes(item) {
  if (!Array.isArray(item.sizes) || item.sizes.length <= 1) return "";

  const sizes = item.sizes;
  const currentSize = selectedSizes[item.id] || sizes[0].label;

  return `<div class="size-selector" data-item-id="${escapeHtml(item.id)}">
    ${sizes
      .map((size) => {
        const isActive = size.label === currentSize;
        return `
          <button type="button"
                  class="size-btn ${isActive ? "active" : ""}"
                  data-item-id="${escapeHtml(item.id)}"
                  data-size="${escapeHtml(size.label)}"
                  data-price="${size.price}"
                  aria-label="${escapeHtml(size.label)} - R${size.price.toFixed(2)}">
            <span class="size-label">${escapeHtml(size.label)}</span>
            <span class="size-price">R${size.price.toFixed(2)}</span>
          </button>
        `;
      })
      .join("")}
  </div>`;
}

// --- Render Menu ---
function renderMenu() {
  const items = getFilteredItems();

  if (items.length === 0) {
    menuGrid.style.display = "none";
    noResults.style.display = "block";
    return;
  }

  menuGrid.style.display = "";
  noResults.style.display = "none";

  const html = items
    .map((item) => {
      const activeSize = Array.isArray(item.sizes)
        ? item.sizes.find((s) => s.label === selectedSizes[item.id]) ||
          item.sizes[0]
        : null;
      const displayPrice = activeSize ? activeSize.price : item.price;
      const tagsHtml = renderItemTags(item);
      const sizeHtml = renderItemSizes(item);

      return `<article class="menu-card" role="listitem" aria-label="${escapeHtml(item.name)}, R${displayPrice.toFixed(2)}">
        <div class="card-body">
          <div class="card-header">
            <h3 class="card-name">${escapeHtml(item.name)}</h3>
            <span class="card-price">R${displayPrice.toFixed(2)}</span>
          </div>
          <p class="card-description">${escapeHtml(item.description)}</p>
          <div class="card-tags">
            ${tagsHtml}
          </div>
          ${sizeHtml}
        </div>
      </article>`;
    })
    .join("");

  menuGrid.innerHTML = html;
}

// --- Size Selection ---
function selectSize(itemId, sizeLabel, price) {
  selectedSizes[itemId] = sizeLabel;

  const selector = menuGrid.querySelector(
    `.size-selector[data-item-id="${CSS.escape(itemId)}"]`
  );
  if (!selector) return;

  const card = selector.closest(".menu-card");
  const priceEl = card.querySelector(".card-price");
  const nameEl = card.querySelector(".card-name");
  priceEl.textContent = `R${price.toFixed(2)}`;
  if (nameEl) {
    card.setAttribute("aria-label", `${nameEl.textContent}, R${price.toFixed(2)}`);
  }

  const buttons = card.querySelectorAll(".size-btn");
  buttons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.size === sizeLabel);
  });
}

// --- Event Handlers ---

// Size button delegation
menuGrid.addEventListener("click", (event) => {
  const btn = event.target.closest(".size-btn");
  if (!btn) return;
  const price = Number(btn.dataset.price);
  if (!Number.isFinite(price)) return;
  selectSize(btn.dataset.itemId, btn.dataset.size, price);
});

// Category pills
document.querySelectorAll(".cat-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".cat-pill").forEach((p) => {
      p.classList.remove("active");
      p.removeAttribute("aria-current");
    });
    pill.classList.add("active");
    pill.setAttribute("aria-current", "page");
    activeCategory = pill.dataset.cat;
    renderMenu();
  });
});

// Filter chips
document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const chosen = chip.dataset.filter;
    const isAlreadyActive = chip.classList.contains("active");

    document.querySelectorAll(".filter-chip").forEach((c) => {
      c.classList.remove("active");
      c.setAttribute("aria-pressed", "false");
    });

    if (chosen === "all" || isAlreadyActive) {
      activeFilter = null;
      const allChip = document.querySelector('.filter-chip[data-filter="all"]');
      if (allChip) {
        allChip.classList.add("active");
        allChip.setAttribute("aria-pressed", "true");
      }
    } else {
      chip.classList.add("active");
      chip.setAttribute("aria-pressed", "true");
      activeFilter = chosen;
    }

    renderMenu();
  });
});

// Search
searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value.trim();
  searchClear.style.display = searchQuery ? "flex" : "none";
  renderMenu();
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  searchQuery = "";
  searchClear.style.display = "none";
  renderMenu();
  searchInput.focus();
});

// Reset filters
resetFilterBtn.addEventListener("click", () => {
  searchInput.value = "";
  searchQuery = "";
  searchClear.style.display = "none";
  activeCategory = "all";
  activeFilter = null;

  document.querySelectorAll(".cat-pill").forEach((p) => {
    p.classList.remove("active");
    p.removeAttribute("aria-current");
  });
  const allCatPill = document.querySelector('.cat-pill[data-cat="all"]');
  if (allCatPill) {
    allCatPill.classList.add("active");
    allCatPill.setAttribute("aria-current", "page");
  }

  document.querySelectorAll(".filter-chip").forEach((c) => {
    c.classList.remove("active");
    c.setAttribute("aria-pressed", "false");
  });
  const allFilterChip = document.querySelector('.filter-chip[data-filter="all"]');
  if (allFilterChip) {
    allFilterChip.classList.add("active");
    allFilterChip.setAttribute("aria-pressed", "true");
  }

  renderMenu();
});

// --- Init ---
loadMenu();
