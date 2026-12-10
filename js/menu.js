// --- State ---
let menuData = null;
let sectionObserver = null;
const visibleSections = new Set();
let isProgrammaticScroll = false;
let scrollLockTimer = null;
let resizeTimer = null;
let activeFilter = null;
let searchQuery = "";
let selectedSizes = {}; // { itemId: sizeLabel }
let copyFeedbackTimer = null;

const ORDER_STORAGE_KEY = "ph_sa_table_order_v1";
const activeTable = (() => {
  const raw = new URLSearchParams(window.location.search).get("table");
  return raw ? raw.trim().slice(0, 20) : "";
})();

function loadOrderState() {
  const empty = { items: {}, notes: "" };
  try {
    const raw = localStorage.getItem(ORDER_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    const items = {};
    if (parsed && typeof parsed.items === "object" && parsed.items !== null) {
      Object.entries(parsed.items).forEach(([key, entry]) => {
        if (
          entry &&
          typeof entry.itemId === "string" &&
          typeof entry.name === "string" &&
          Number.isInteger(entry.qty) &&
          entry.qty > 0 &&
          Number.isFinite(entry.price)
        ) {
          items[key] = {
            itemId: entry.itemId,
            name: entry.name,
            size: typeof entry.size === "string" ? entry.size : "",
            price: entry.price,
            qty: entry.qty,
          };
        }
      });
    }
    return {
      items,
      notes: typeof parsed?.notes === "string" ? parsed.notes : "",
    };
  } catch {
    return empty;
  }
}

let orderState = loadOrderState();

const TAG_LABELS = {
  popular: "Popular",
  deal: "Deal",
  spicy: "Spicy",
  vegetarian: "Vegetarian",
};

// --- DOM refs ---
const menuGrid = document.getElementById("menu-grid");
const dealBanner = document.getElementById("deal-banner");
const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");
const searchStatus = document.getElementById("search-status");
const noResults = document.getElementById("no-results");
const noResultsMessage = document.getElementById("no-results-message");
const resetFilterBtn = document.getElementById("reset-filters");
const openBadge = document.getElementById("open-badge");
const tableBadge = document.getElementById("table-badge");
const drawerTableBadge = document.getElementById("drawer-table-badge");
const stickyControls = document.querySelector(".sticky-controls");
const categoryNav = document.querySelector(".category-nav");
const orderBar = document.getElementById("order-bar");
const orderBarBtn = document.getElementById("order-bar-btn");
const orderBarCount = document.getElementById("order-bar-count");
const orderBarTotal = document.getElementById("order-bar-total");
const orderBackdrop = document.getElementById("order-backdrop");
const orderDrawer = document.getElementById("order-drawer");
const orderItemsList = document.getElementById("order-items-list");
const orderEmptyState = document.getElementById("order-empty-state");
const orderNotesInput = document.getElementById("order-notes");
const orderDrawerTotal = document.getElementById("order-drawer-total");
const copyOrderBtn = document.getElementById("copy-order-btn");
const copyOrderFeedback = document.getElementById("copy-order-feedback");
const clearOrderBtn = document.getElementById("clear-order-btn");
const closeOrderBtn = document.getElementById("close-order-btn");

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
    reconcileOrderWithMenu();
    renderCategoryCounts();
    renderMenu();
    renderOrderUI();
  } catch (err) {
    console.error("Failed to load menu:", err);
    menuGrid.innerHTML =
      '<p style="text-align:center;padding:32px;">Failed to load menu. Please refresh.</p>';
  }
}

// --- Category Counts ---
function renderCategoryCounts(items = menuData?.items || []) {
  if (!menuData) return;
  const counts = new Map();
  items.forEach((item) => {
    counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1);
  });

  const pills = document.querySelectorAll(".cat-pill");
  pills.forEach((pill) => {
    const countEl = pill.querySelector(".cat-count");
    if (!countEl) return;
    const count = counts.get(pill.dataset.cat) || 0;
    countEl.textContent = `(${count})`;
  });
}

// --- Sticky Offset & Scrollspy Helpers ---
function syncStickyOffset() {
  if (!stickyControls) return 0;
  const height = Math.ceil(stickyControls.getBoundingClientRect().height);
  document.documentElement.style.setProperty("--sticky-offset", `${height + 8}px`);
  return height;
}

function setActivePill(catId) {
  const pills = document.querySelectorAll(".cat-pill");
  let activePill = null;

  pills.forEach((pill) => {
    const isMatch = pill.dataset.cat === catId && !pill.disabled;
    pill.classList.toggle("active", isMatch);
    if (isMatch) {
      pill.setAttribute("aria-current", "page");
      activePill = pill;
    } else {
      pill.removeAttribute("aria-current");
    }
  });

  // Keep active pill visible inside horizontal mobile nav without causing vertical scroll
  if (activePill && categoryNav) {
    const navRect = categoryNav.getBoundingClientRect();
    const pillRect = activePill.getBoundingClientRect();
    if (pillRect.left < navRect.left || pillRect.right > navRect.right) {
      const targetLeft =
        activePill.offsetLeft - categoryNav.clientWidth / 2 + activePill.offsetWidth / 2;
      categoryNav.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    }
  }
}

function getActiveSectionFromPosition(sections, stickyHeight) {
  if (sections.length === 0) return null;

  const atBottom =
    window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
  if (atBottom) {
    return sections[sections.length - 1].dataset.cat;
  }

  const firstVisible = sections.find((s) => visibleSections.has(s.dataset.cat));
  if (firstVisible) {
    return firstVisible.dataset.cat;
  }

  const thresholdY = stickyHeight + 20;
  let current = sections[0].dataset.cat;
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= thresholdY) {
      current = section.dataset.cat;
    } else {
      break;
    }
  }
  return current;
}

function setupScrollspy() {
  if (sectionObserver) {
    sectionObserver.disconnect();
    sectionObserver = null;
  }
  visibleSections.clear();

  const stickyHeight = syncStickyOffset();
  const sections = Array.from(document.querySelectorAll(".menu-section"));
  if (sections.length === 0) return;

  sectionObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const cat = entry.target.dataset.cat;
        if (entry.isIntersecting) {
          visibleSections.add(cat);
        } else {
          visibleSections.delete(cat);
        }
      });

      if (isProgrammaticScroll) return;
      const nextCat = getActiveSectionFromPosition(sections, stickyHeight);
      if (nextCat) {
        setActivePill(nextCat);
      }
    },
    {
      rootMargin: `-${stickyHeight + 12}px 0px -55% 0px`,
      threshold: 0,
    }
  );

  sections.forEach((section) => sectionObserver.observe(section));
}

// --- Filter & Search Logic ---
function getFilteredItems() {
  if (!menuData) return [];

  let items = menuData.items;

  // Tag / dietary filter
  if (activeFilter) {
    items = items.filter(
      (i) => i.dietary?.includes(activeFilter) || i.tags?.includes(activeFilter)
    );
  }

  // Search filter
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    const categoryNames = new Map(
      menuData.categories.map((c) => [c.id, c.name.toLowerCase()])
    );

    items = items.filter((i) => {
      const catName = categoryNames.get(i.categoryId) || "";
      const tagsText = [...(i.dietary || []), ...(i.tags || [])].join(" ").toLowerCase();

      return (
        i.name.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        catName.includes(q) ||
        tagsText.includes(q)
      );
    });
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

// --- Order Tray Helpers ---
function saveOrderState() {
  try {
    localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(orderState));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function getActiveSizeForItem(item) {
  if (!Array.isArray(item.sizes) || item.sizes.length === 0) return null;
  return item.sizes.find((s) => s.label === selectedSizes[item.id]) || item.sizes[0];
}

function getCartKey(itemId, sizeLabel = "") {
  return sizeLabel ? `${itemId}::${sizeLabel}` : itemId;
}

function reconcileOrderWithMenu() {
  if (!menuData?.items) return;
  const itemMap = new Map(menuData.items.map((item) => [item.id, item]));
  const nextItems = {};

  Object.entries(orderState.items).forEach(([key, entry]) => {
    const item = itemMap.get(entry.itemId);
    if (!item) return;

    let price = item.price;
    let sizeLabel = "";
    if (Array.isArray(item.sizes) && item.sizes.length > 0) {
      const matchedSize = item.sizes.find((s) => s.label === entry.size) || item.sizes[0];
      price = matchedSize.price;
      sizeLabel = matchedSize.label;
    }

    const canonicalKey = getCartKey(item.id, sizeLabel);
    const existingQty = nextItems[canonicalKey]?.qty || 0;
    nextItems[canonicalKey] = {
      itemId: item.id,
      name: item.name,
      size: sizeLabel,
      price,
      qty: existingQty + entry.qty,
    };
  });

  orderState.items = nextItems;
  saveOrderState();
}

function renderOrderActionHtml(item, buttonLabel = "+ Add to Order") {
  const activeSize = getActiveSizeForItem(item);
  const sizeLabel = activeSize ? activeSize.label : "";
  const cartKey = getCartKey(item.id, sizeLabel);
  const qty = orderState.items[cartKey]?.qty || 0;
  const itemLabel = sizeLabel ? `${item.name} (${sizeLabel})` : item.name;

  if (qty === 0) {
    return `<button type="button"
                    class="btn-add-order"
                    data-order-action="add"
                    data-item-id="${escapeHtml(item.id)}"
                    data-size="${escapeHtml(sizeLabel)}">${escapeHtml(buttonLabel)}</button>`;
  }

  return `<div class="qty-stepper" role="group" aria-label="Quantity for ${escapeHtml(itemLabel)}">
    <button type="button"
            class="qty-btn"
            data-order-action="dec"
            data-cart-key="${escapeHtml(cartKey)}"
            aria-label="Decrease quantity of ${escapeHtml(itemLabel)}">&minus;</button>
    <span class="qty-value">${qty}</span>
    <button type="button"
            class="qty-btn"
            data-order-action="inc"
            data-cart-key="${escapeHtml(cartKey)}"
            aria-label="Increase quantity of ${escapeHtml(itemLabel)}">+</button>
  </div>`;
}

function addItemToOrder(itemId, sizeLabel = "") {
  if (!menuData?.items) return;
  const item = menuData.items.find((i) => i.id === itemId);
  if (!item) return;

  let price = item.price;
  let resolvedSize = "";
  if (Array.isArray(item.sizes) && item.sizes.length > 0) {
    const matchedSize =
      item.sizes.find((s) => s.label === (sizeLabel || selectedSizes[item.id])) || item.sizes[0];
    price = matchedSize.price;
    resolvedSize = matchedSize.label;
  }

  const cartKey = getCartKey(item.id, resolvedSize);
  const current = orderState.items[cartKey];
  orderState.items[cartKey] = {
    itemId: item.id,
    name: item.name,
    size: resolvedSize,
    price,
    qty: (current?.qty || 0) + 1,
  };
  saveOrderState();
  syncOrderContainers(item.id, "add");
  renderOrderUI();
}

function updateOrderItemQty(cartKey, delta) {
  const entry = orderState.items[cartKey];
  if (!entry) return;

  const nextQty = entry.qty + delta;
  if (nextQty <= 0) {
    delete orderState.items[cartKey];
  } else {
    entry.qty = nextQty;
  }

  saveOrderState();
  syncOrderContainers(entry.itemId, nextQty <= 0 ? "removed" : delta > 0 ? "inc" : "dec");
  renderOrderUI();
}

function syncOrderContainers(itemId, triggerAction = "") {
  if (!menuData?.items) return;
  const item = menuData.items.find((i) => i.id === itemId);
  if (!item) return;

  const activeSize = getActiveSizeForItem(item);
  const sizeLabel = activeSize ? activeSize.label : "";
  const cartKey = getCartKey(item.id, sizeLabel);
  const containers = document.querySelectorAll(
    `.card-order-actions[data-item-id="${CSS.escape(itemId)}"]`
  );

  containers.forEach((container) => {
    const hadFocus = container.contains(document.activeElement);
    const label = container.dataset.buttonLabel || "+ Add to Order";
    container.dataset.cartKey = cartKey;
    container.innerHTML = renderOrderActionHtml(item, label);

    if (hadFocus) {
      const targetBtn =
        triggerAction === "add"
          ? container.querySelector('[data-order-action="inc"]')
          : triggerAction === "removed"
            ? container.querySelector('[data-order-action="add"]')
            : container.querySelector(`[data-order-action="${triggerAction}"]`);
      targetBtn?.focus();
    }
  });
}

function getOrderTotals() {
  let count = 0;
  let total = 0;
  Object.values(orderState.items).forEach((entry) => {
    count += entry.qty;
    total += entry.price * entry.qty;
  });
  return { count, total };
}

function renderOrderUI() {
  const { count, total } = getOrderTotals();
  const entries = Object.entries(orderState.items);

  if (orderBar && orderBarCount && orderBarTotal) {
    orderBarCount.textContent = `${count} ${count === 1 ? "item" : "items"}`;
    orderBarTotal.textContent = `R${total.toFixed(2)}`;
    orderBar.style.display = count > 0 ? "block" : "none";
    document.body.classList.toggle("has-order-bar", count > 0);
  }

  if (orderDrawerTotal) {
    orderDrawerTotal.textContent = `R${total.toFixed(2)}`;
  }

  if (copyOrderBtn) {
    copyOrderBtn.disabled = count === 0;
  }

  if (clearOrderBtn) {
    clearOrderBtn.hidden = count === 0;
  }

  if (orderItemsList && orderEmptyState) {
    const activeBtn = orderItemsList.contains(document.activeElement)
      ? document.activeElement.closest("[data-order-action]")
      : null;
    const focusedAction = activeBtn?.dataset.orderAction || "";
    const focusedCartKey = activeBtn?.dataset.cartKey || "";

    orderEmptyState.hidden = entries.length > 0;
    orderItemsList.innerHTML = entries
      .map(([cartKey, entry]) => {
        const lineTotal = entry.price * entry.qty;
        const sizeLine = entry.size ? `${escapeHtml(entry.size)} · ` : "";
        const itemLabel = entry.size ? `${entry.name} (${entry.size})` : entry.name;
        return `<li class="order-item-row">
          <div class="order-item-info">
            <div class="order-item-name">${escapeHtml(entry.name)}</div>
            <div class="order-item-meta">${sizeLine}R${entry.price.toFixed(2)} each</div>
          </div>
          <div class="order-item-controls">
            <div class="qty-stepper" role="group" aria-label="Quantity for ${escapeHtml(itemLabel)}">
              <button type="button"
                      class="qty-btn"
                      data-order-action="dec"
                      data-cart-key="${escapeHtml(cartKey)}"
                      aria-label="Decrease quantity of ${escapeHtml(itemLabel)}">&minus;</button>
              <span class="qty-value">${entry.qty}</span>
              <button type="button"
                      class="qty-btn"
                      data-order-action="inc"
                      data-cart-key="${escapeHtml(cartKey)}"
                      aria-label="Increase quantity of ${escapeHtml(itemLabel)}">+</button>
            </div>
            <span class="order-item-subtotal">R${lineTotal.toFixed(2)}</span>
          </div>
        </li>`;
      })
      .join("");

    if (focusedAction && focusedCartKey) {
      const nextBtn = orderItemsList.querySelector(
        `[data-order-action="${CSS.escape(focusedAction)}"][data-cart-key="${CSS.escape(focusedCartKey)}"]`
      );
      if (nextBtn) {
        nextBtn.focus();
      } else {
        closeOrderBtn?.focus();
      }
    }
  }

  if (orderNotesInput && orderNotesInput.value !== orderState.notes) {
    orderNotesInput.value = orderState.notes;
  }
}

function openOrderDrawer() {
  if (!orderDrawer || !orderBackdrop) return;
  renderOrderUI();
  orderBackdrop.hidden = false;
  orderDrawer.hidden = false;
  document.body.classList.add("drawer-open");
  closeOrderBtn?.focus();
}

function closeOrderDrawer() {
  if (!orderDrawer || !orderBackdrop || orderDrawer.hidden) return;
  orderBackdrop.hidden = true;
  orderDrawer.hidden = true;
  document.body.classList.remove("drawer-open");
  if (orderBar && orderBar.style.display !== "none") {
    orderBarBtn?.focus();
  }
}

function buildOrderSummaryText() {
  const entries = Object.values(orderState.items);
  if (entries.length === 0) return "";

  const lines = [activeTable ? `Pizza Hut Order — Table ${activeTable}` : "Pizza Hut Order"];
  let total = 0;

  entries.forEach((entry) => {
    const lineTotal = entry.price * entry.qty;
    total += lineTotal;
    const sizeSuffix = entry.size ? ` (${entry.size})` : "";
    lines.push(`${entry.qty}x ${entry.name}${sizeSuffix} — R${lineTotal.toFixed(2)}`);
  });

  if (orderState.notes.trim()) {
    lines.push(`Notes: ${orderState.notes.trim()}`);
  }
  lines.push(`Total: R${total.toFixed(2)}`);
  return lines.join("\n");
}

async function copyOrderSummary() {
  const text = buildOrderSummaryText();
  if (!text) return;

  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.appendChild(helper);
    helper.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    document.body.removeChild(helper);
  }

  if (copyOrderFeedback) {
    clearTimeout(copyFeedbackTimer);
    copyOrderFeedback.textContent = copied
      ? "Copied! Show this summary to your waiter."
      : "Could not auto-copy. Please copy from your browser or read items to your waiter.";
    copyFeedbackTimer = setTimeout(() => {
      copyOrderFeedback.textContent = "";
    }, 4000);
  }
}

function renderTableBadges() {
  const label = activeTable ? `Table ${activeTable}` : "";
  [tableBadge, drawerTableBadge].forEach((badge) => {
    if (!badge) return;
    badge.textContent = label;
    badge.style.display = activeTable ? "inline-flex" : "none";
  });
}

// --- Deal of the Day Banner ---
function getFeaturedDeal() {
  if (!menuData?.items) return null;
  return (
    menuData.items.find((i) => i.tags?.includes("deal") && i.tags?.includes("popular")) ||
    menuData.items.find((i) => i.tags?.includes("deal")) ||
    null
  );
}

function renderDealBanner() {
  if (!dealBanner) return;
  const deal = getFeaturedDeal();
  if (!deal || searchQuery || activeFilter) {
    dealBanner.style.display = "none";
    dealBanner.innerHTML = "";
    return;
  }

  const servesBadge = deal.serves
    ? `<span class="deal-serves">${escapeHtml(deal.serves)}</span>`
    : "";

  dealBanner.style.display = "block";
  dealBanner.innerHTML = `
    <div class="deal-banner-card">
      <div class="deal-banner-meta">
        <span class="deal-eyebrow">Deal of the Day</span>
        ${servesBadge}
      </div>
      <div class="deal-banner-body">
        <div>
          <h2 class="deal-banner-title">${escapeHtml(deal.name)}</h2>
          <p class="deal-banner-desc">${escapeHtml(deal.description)}</p>
        </div>
        <div class="deal-banner-actions">
          <span class="deal-banner-price">R${deal.price.toFixed(2)}</span>
          <div class="card-order-actions"
               data-item-id="${escapeHtml(deal.id)}"
               data-cart-key="${escapeHtml(deal.id)}"
               data-button-label="+ Add Deal">
            ${renderOrderActionHtml(deal, "+ Add Deal")}
          </div>
        </div>
      </div>
    </div>
  `;
}

// --- Render Card ---
function renderCard(item) {
  const activeSize = getActiveSizeForItem(item);
  const displayPrice = activeSize ? activeSize.price : item.price;
  const sizeLabel = activeSize ? activeSize.label : "";
  const cartKey = getCartKey(item.id, sizeLabel);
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
      <div class="card-order-actions" data-item-id="${escapeHtml(item.id)}" data-cart-key="${escapeHtml(cartKey)}">
        ${renderOrderActionHtml(item)}
      </div>
    </div>
  </article>`;
}

// --- Search Status ---
function formatFilterSummary() {
  const parts = [];
  if (searchQuery) parts.push(`"${searchQuery}"`);
  if (activeFilter) parts.push(`${TAG_LABELS[activeFilter] || activeFilter} filter`);
  return parts.join(" with the ");
}

function updateSearchStatus(itemsCount) {
  if (!searchStatus) return;
  const summary = formatFilterSummary();
  if (!summary || itemsCount === 0) {
    searchStatus.textContent = "";
    return;
  }

  const noun = itemsCount === 1 ? "result" : "results";
  searchStatus.textContent = `Showing ${itemsCount} ${noun} for ${summary}`;
}

// --- Render Menu ---
function renderMenu() {
  if (!menuData) return;
  const items = getFilteredItems();

  renderDealBanner();
  renderCategoryCounts(items);
  updateSearchStatus(items.length);

  if (items.length === 0) {
    if (sectionObserver) {
      sectionObserver.disconnect();
      sectionObserver = null;
    }
    visibleSections.clear();
    menuGrid.innerHTML = "";
    menuGrid.style.display = "none";
    noResults.style.display = "block";

    if (noResultsMessage) {
      const summary = formatFilterSummary();
      noResultsMessage.textContent = summary
        ? `Nothing on the menu matched ${summary}.`
        : "No menu items available.";
    }

    document.querySelectorAll(".cat-pill").forEach((pill) => {
      pill.disabled = true;
      pill.classList.remove("active");
      pill.removeAttribute("aria-current");
    });
    return;
  }

  menuGrid.style.display = "";
  noResults.style.display = "none";

  const activeCategoryIds = new Set();
  const sectionsHtml = menuData.categories
    .map((cat) => {
      const catItems = items.filter((i) => i.categoryId === cat.id);
      if (catItems.length === 0) return "";
      activeCategoryIds.add(cat.id);
      const headingLabel = cat.icon
        ? `${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}`
        : escapeHtml(cat.name);

      return `
        <section id="cat-${escapeHtml(cat.id)}" class="menu-section" data-cat="${escapeHtml(cat.id)}" aria-labelledby="heading-${escapeHtml(cat.id)}">
          <h2 id="heading-${escapeHtml(cat.id)}" class="section-heading">${headingLabel}</h2>
          <div class="menu-grid" role="list">
            ${catItems.map(renderCard).join("")}
          </div>
        </section>`;
    })
    .join("");

  menuGrid.innerHTML = sectionsHtml;

  document.querySelectorAll(".cat-pill").forEach((pill) => {
    pill.disabled = !activeCategoryIds.has(pill.dataset.cat);
  });

  setupScrollspy();
  const sections = Array.from(document.querySelectorAll(".menu-section"));
  const activeCat = getActiveSectionFromPosition(sections, syncStickyOffset());
  if (activeCat) {
    setActivePill(activeCat);
  }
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

  syncOrderContainers(itemId);
}

// --- Event Handlers ---

function handleOrderActionClick(event) {
  const actionBtn = event.target.closest("[data-order-action]");
  if (!actionBtn) return false;

  const action = actionBtn.dataset.orderAction;
  if (action === "add") {
    addItemToOrder(actionBtn.dataset.itemId, actionBtn.dataset.size || "");
    return true;
  }
  if (action === "inc") {
    updateOrderItemQty(actionBtn.dataset.cartKey, 1);
    return true;
  }
  if (action === "dec") {
    updateOrderItemQty(actionBtn.dataset.cartKey, -1);
    return true;
  }
  return false;
}

// Size button & order action delegation
menuGrid.addEventListener("click", (event) => {
  if (handleOrderActionClick(event)) return;

  const btn = event.target.closest(".size-btn");
  if (!btn) return;
  const price = Number(btn.dataset.price);
  if (!Number.isFinite(price)) return;
  selectSize(btn.dataset.itemId, btn.dataset.size, price);
});

dealBanner?.addEventListener("click", (event) => {
  handleOrderActionClick(event);
});

orderItemsList?.addEventListener("click", (event) => {
  const actionBtn = event.target.closest("[data-order-action]");
  if (!actionBtn) return;

  const action = actionBtn.dataset.orderAction;
  const cartKey = actionBtn.dataset.cartKey;
  if (!cartKey) return;

  if (action === "inc") {
    updateOrderItemQty(cartKey, 1);
  } else if (action === "dec") {
    updateOrderItemQty(cartKey, -1);
  }
});

orderBarBtn?.addEventListener("click", openOrderDrawer);
closeOrderBtn?.addEventListener("click", closeOrderDrawer);
orderBackdrop?.addEventListener("click", closeOrderDrawer);
copyOrderBtn?.addEventListener("click", copyOrderSummary);

clearOrderBtn?.addEventListener("click", () => {
  const itemIds = new Set(Object.values(orderState.items).map((entry) => entry.itemId));
  orderState.items = {};
  saveOrderState();
  itemIds.forEach((id) => syncOrderContainers(id, "removed"));
  renderOrderUI();
  closeOrderBtn?.focus();
});

orderNotesInput?.addEventListener("input", (event) => {
  orderState.notes = event.target.value;
  saveOrderState();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && orderDrawer && !orderDrawer.hidden) {
    closeOrderDrawer();
  }
});

// Category pills (jump to section)
document.querySelectorAll(".cat-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    const cat = pill.dataset.cat;
    const targetSection = document.getElementById(`cat-${cat}`);
    if (!targetSection) return;

    syncStickyOffset();
    setActivePill(cat);
    isProgrammaticScroll = true;
    clearTimeout(scrollLockTimer);
    scrollLockTimer = setTimeout(() => {
      isProgrammaticScroll = false;
    }, 650);

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    targetSection.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "start",
    });
  });
});

// Bottom-of-page scrollspy check (ensures last short category activates)
window.addEventListener(
  "scroll",
  () => {
    if (isProgrammaticScroll) return;
    const sections = Array.from(document.querySelectorAll(".menu-section"));
    if (sections.length === 0) return;

    const atBottom =
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (atBottom) {
      setActivePill(sections[sections.length - 1].dataset.cat);
    }
  },
  { passive: true }
);

// Recompute sticky offset and scrollspy margins on viewport resize
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    setupScrollspy();
  }, 150);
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
  if (window.scrollY > 120) {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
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
  activeFilter = null;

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
renderTableBadges();
renderOrderUI();
syncStickyOffset();
loadMenu();
