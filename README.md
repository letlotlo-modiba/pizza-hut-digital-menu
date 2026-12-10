# Pizza Hut South Africa — Digital QR Menu

A fast, mobile-first digital menu built for table-side QR dining in South Africa using plain HTML, CSS, and vanilla JavaScript.

## Features

- **Live Open/Closed Status**: Computes store hours (`10:00 – 21:00` SAST, `Africa/Johannesburg`) in real time.
- **Sticky Search & Category Scrollspy**: Search across item names, descriptions, categories, and tags (`vegetarian`, `spicy`, `popular`, `deal`), with live category counts, status text, and dynamic empty-state messaging.
- **Quick Dietary & Tag Filters**: Toggleable chips (**All**, **Popular**, **Vegetarian**, **Spicy**, **Deals**) that combine cleanly with search.
- **Deal of the Day Banner**: Highlights a featured combo at the top and hides automatically while searching or filtering so results stay in view.
- **Interactive Pizza Sizes**: Switch between `Medium` and `Large` pricing directly on pizza cards.
- **Table Order Tray & QR Table Badge**:
  - Reads `?table=<number>` from the URL (e.g., `?table=7`) to display a **Table 7** badge in the header, drawer, and order summary.
  - Per-item `+ Add to Order` / `- qty +` steppers (tracked per item and size) persisted in `localStorage`.
  - Floating bottom summary bar opening a slide-up drawer with kitchen/waiter notes and one-tap **Copy Order for Waiter**.

---

## 1. How to Run Locally

Because `js/menu.js` fetches `data/menu.json` via `fetch()`, opening `index.html` directly from the filesystem (`file://`) will be blocked by browser CORS rules. Serve the project directory with any static HTTP server:

```bash
# Option 1: Python 3 built-in server
python3 -m http.server 8000
```

Then open:

- Standard menu: `http://localhost:8000`
- With a QR table parameter: `http://localhost:8000/?table=7`

*(Alternatively, use the VS Code **Live Server** extension or `npx serve .`.)*

---

## 2. Design Choices

- **Palette**: Built around Pizza Hut's signature red (`#E31837` / `--red`, `#B8122D` / `--red-dark` hover) paired with a warm cream canvas (`#FFF8F0` / `--cream`), crisp white cards (`#FFFFFF`), and high-contrast neutrals (`#1A1A1A`, `#444444`, `#888888`) for readability in varied restaurant lighting.
- **Typography**: Uses the native system UI font stack (`-apple-system`, `BlinkMacSystemFont`, `'Segoe UI'`, `Roboto`, `'Helvetica Neue'`, `Arial`, `sans-serif`) for zero web-font download latency on mobile connections, with `font-variant-numeric: tabular-nums` so ZAR prices (`R129.90`) and quantity totals align cleanly.
- **Mobile-First Layout**: Designed first for one-handed phone browsing (1-column cards, `44px+` touch targets, horizontally scrollable filter/category bars, and a bottom-anchored order bar/drawer), then progressively expanded at `640px` (2 columns), `980px` (3 columns), and `1280px` (4 columns).
- **JSON Structure (`data/menu.json`)**: Separates menu content from markup into three sections:
  - `restaurant`: Locale, currency (`R`), timezone (`Africa/Johannesburg`), and operating hours.
  - `categories`: Ordered category definitions (`deals`, `pizzas`, `sides`, `desserts`, `drinks`) with IDs, display names, and icons.
  - `items`: Flat array referencing `categoryId`, `tags`, `dietary` labels, optional `serves` text, and optional per-item `sizes` arrays for pizzas.

---

## 3. What Was Left Out (and Why)

- **Online Payments & Checkout**: Processing card/EFT payments requires a secure backend, merchant credentials, and PCI compliance, which is out of scope for a static frontend menu. Instead, diners build a tray and copy a formatted summary for their waiter.
- **Live Kitchen / POS Integration**: Real-time order submission and live stock sync require authenticated restaurant POS APIs. Local `localStorage` persistence provides a reliable table-side scratchpad without backend dependencies.
- **Food Photography**: Omitted heavy product photos to keep page load near-instant on mobile data, avoid mismatched stock imagery, and keep cards compact and scannable.
- **Multi-Branch / Delivery Flows**: Focused specifically on a single dine-in South African store (`?table=` QR flow) rather than address lookup or delivery fee calculation.

---

## 4. Approximate Time Spent

- **~6–8 hours** across two days (December 9–10, 2026), covering the `data/menu.json` dataset, Pizza Hut SVG wordmark and mobile-first CSS, search/filter/scrollspy JavaScript, the table order tray, and testing/refinement.

---

## 5. AI Tools Used

- **Antigravity** (AI coding assistant): Used as an interactive development partner to:
  - Guide implementation structure and step-by-step architecture (JSON schema, sticky scrollspy behavior, dynamic search/filter matching, and the table order tray).
  - Verify the implementation across `index.html`, `css/style.css`, and `js/menu.js` (checking DOM ID references, accessibility attributes, `localStorage` edge cases, and responsive CSS alignment).
  - Identify and correct implementation mistakes and typos (such as fixing a misplaced `.search-input::-webkit-search-cancel-button` selector that overwrote `.search-input` styling, restoring a missing `return items;` in `getFilteredItems()`, and syncing dynamic category counts, status text, and keyboard focus).
