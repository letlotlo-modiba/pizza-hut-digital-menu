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
const searchStatus = document.getElementById("search-status");
const noResults = document.getElementById("no-results");
const noResultsMessage = document.getElementById("no-results-message");
const resetFilterBtn = document.getElementById("reset-filters");
const openBadge = document.getElementById("open-badge");
const stickyControls = document.querySelector(".sticky-controls");
const categoryNav = document.querySelector(".category-nav");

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

// --- Render Card ---
function renderCard(item) {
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
syncStickyOffset();
loadMenu();
