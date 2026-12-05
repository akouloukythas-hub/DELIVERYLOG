# DeliveryLog (WorkTrack Pro) — Design System

> **Source of Truth** για όλο το UI/UX του DeliveryLog.  
> Stack: React, TypeScript, Tailwind CSS, `shadcn/ui`, `@phosphor-icons/react`, Clerk (`UserButton`), `tabular-nums`.

---

## 1. Design Philosophy

Το DeliveryLog είναι ένα **high-precision work & financial tracker** για καθημερινή χρήση σε κινητό (μετά τη βάρδια) και desktop (ανάλυση & import).
- **Precision over Decoration**: Καθαρό monochrome foundation με αυστηρή οπτική ιεραρχία. Μηδέν 3D illustrations, μηδέν διακοσμητικός θόρυβος.
- **Dual Theme (Light & Dark)**: Πλήρης υποστήριξη Light Mode (crisp white/off-white Bento surfaces) και Dark Mode (deep zinc/near-black, χωρίς pure `#000000`/`#FFFFFF` halation).
- **Semantic Color Discipline**: Το χρώμα έχει **μόνο λειτουργικό ρόλο** (θετικό/αρνητικό delta, active states, warnings).
- **Greek-First Typography**: Όλα τα layouts σχεδιάζονται με δεδομένο ότι οι ελληνικές ετικέτες (π.χ. *«Καθαρό Ωρομίσθιο»*, *«Παραγγελίες / Ώρα»*) είναι μακρύτερες από τις αγγλικές.

---

## 2. Color Tokens (CSS Variables — `index.css`)

Χρησιμοποιούμε CSS custom properties συμβατά με Tailwind & `shadcn/ui`.

### Light Mode (`:root`) — Crisp Bento White
- **Canvas Background (`--bg-canvas`)**: `#F6F7F9` (απαλό off-white για να «γράφουν» οι λευκές κάρτες)
- **Card Surface (`--bg-surface`)**: `#FFFFFF`
- **Elevated / Subtle Surface (`--bg-subtle`)**: `#F1F3F5` (για pills, inputs, inactive tracks)
- **Border (`--border-default`)**: `#E4E7EC` (`1px solid`, subtle)
- **Text Primary (`--text-primary`)**: `#0F1115` (WCAG AAA contrast)
- **Text Secondary (`--text-secondary`)**: `#525866` (WCAG AA — **όχι** ανοιχτό γκρι)
- **Text Muted (`--text-muted`)**: `#868C98` (για δεκαδικά, σύμβολο `€`, axis labels)
- **Active Pill / Primary CTA (`--accent-primary`)**: `#111318` με text `#FFFFFF`

### Dark Mode (`.dark`) — Precision Monochrome
- **Canvas Background (`--bg-canvas`)**: `#0A0A0C`
- **Card Surface (`--bg-surface`)**: `#141417`
- **Elevated / Subtle Surface (`--bg-subtle`)**: `#1E1E22`
- **Border (`--border-default`)**: `rgba(255, 255, 255, 0.08)` (`1px solid`)
- **Text Primary (`--text-primary`)**: `#F4F4F5` (off-white, αποφυγή eye strain)
- **Text Secondary (`--text-secondary`)**: `#A1A1AA`
- **Text Muted (`--text-muted`)**: `#71717A`
- **Active Pill / Primary CTA (`--accent-primary`)**: `#F4F4F5` με text `#0A0A0C`

### Semantic Colors (Κοινά, προσαρμοσμένα σε Light/Dark)
- **Positive / Up**:
  - Light: Text `#047857`, Bg `rgba(16, 185, 129, 0.12)`
  - Dark: Text `#34D399`, Bg `rgba(52, 211, 153, 0.14)`
- **Negative / Down**:
  - Light: Text `#BE123C`, Bg `rgba(244, 63, 94, 0.12)`
  - Dark: Text `#FB7185`, Bg `rgba(251, 113, 133, 0.14)`
- **Warning / Holiday / Neutral Accent**:
  - Light: Text `#B45309`, Bg `rgba(245, 158, 11, 0.12)`
  - Dark: Text `#FBBF24`, Bg `rgba(251, 191, 36, 0.14)`

> **Κανόνας Polarity**: Για έξοδα (π.χ. `Fuel Cost`, `€/100km`), η **μείωση (`▼`) είναι Positive (Πράσινο)** και η **αύξηση (`▲`) είναι Negative (Κόκκινο)**. Ποτέ τυφλή σύνδεση `▼ = κόκκινο`.

---

## 3. Typography & Number Styling

- **Font Family**: `'Inter', 'Plus Jakarta Sans', system-ui, sans-serif` (με πλήρη υποστήριξη ελληνικών χαρακτήρων).
- **Mandatory `tabular-nums`**: Κάθε ποσό, ποσοστό, ώρα, χιλιόμετρο και τιμή πίνακα **πρέπει** να έχει `font-variant-numeric: tabular-nums` (`tabular-nums` class).

### Type Scale
| Role | Size / Weight | Line Height | Usage |
| :--- | :--- | :--- | :--- |
| **Page Title** | `20px–24px` (`text-xl md:text-2xl`) · `600` | `1.2` | Τίτλος σελίδας στο header |
| **Hero KPI** | `28px–32px` (`text-3xl`) · `600` | `1.1` | Κύρια νούμερα στις Top 4 κάρτες |
| **Section Title** | `15px–16px` (`text-base`) · `600` | `1.3` | Τίτλοι καρτών & γραφημάτων |
| **Body / Table** | `14px` (`text-sm`) · `400–500` | `1.5` | Δεδομένα, inputs, λίστες |
| **Label / Meta** | `12px` (`text-xs`) · `500` | `1.4` | KPI labels, timestamps, badges |

### Financial Number Styling (De-emphasis Rule)
Στα μεγάλα ποσά KPI (π.χ. `1.420,75 €`):
- Το ακέραιο μέρος (`1.420`): `text-primary`, `font-semibold`.
- Τα δεκαδικά (`,75`) και το σύμβολο (`€`): `text-muted`, ελαφρώς μικρότερα (`text-lg` δίπλα σε `text-3xl`), ώστε το μάτι να διαβάζει ακαριαία το κύριο ποσό.

---

## 4. Layout & Navigation Architecture

### App Shell (2-Column Responsive)
- **Desktop (`>= lg` / `1024px`)**:
  - **Left Sidebar (`240px` fixed)**:
    - Top: DeliveryLog brand mark.
    - Nav items: `Dashboard`, `Καταχώρηση` (WorkLog), `Ιστορικό` (Entries), `Import`, `Ρυθμίσεις`.
    - Active item: Solid pill (`bg-[var(--accent-primary)] text-[var(--bg-surface)] rounded-xl font-medium`).
    - Inactive items: `text-secondary hover:bg-[var(--bg-subtle)]`.
    - Bottom: Compact Theme Toggle (Light / Dark / System).
  - **Top Header Bar (`64px` height)**:
    - Left: Page Title + Global Period Filter (στο Dashboard).
    - Right: Quick Action (`+ Νέα Βάρδια` CTA) + **Profile Avatar (`Clerk <UserButton />`)**.
- **Mobile (`< lg`)**:
  - **Top Header Bar (`56px` sticky, backdrop-blur)**:
    - Left: Page Title (ή compact logo).
    - Right: Theme Toggle icon button + **Profile Avatar (`Clerk <UserButton />`)** (πάνω δεξιά).
  - **Bottom Navigation Bar (`64px` + `env(safe-area-inset-bottom)` fixed)**:
    - 4–5 καθαρά tabs με `@phosphor-icons/react` (active: `weight="fill"`, inactive: `weight="regular"`).
    - Tabs: `Dashboard`, `Βάρδια`, `Ιστορικό`, `Import`, `Ρυθμίσεις`.
    - Ενιαίο active χρώμα (όχι διαφορετικό χρώμα ανά tab).
    - Minimum touch target: `44x44px`.

### Spacing, Shadows & Concentric Border Radius
- **Card Radius**: `rounded-2xl` (`16px`)
- **Button / Input / Nav Pill Radius**: `rounded-xl` (`12px`)
- **Badge / Delta Pill Radius**: `rounded-full` (`9999px`)
- **Card Padding**: `p-4 md:p-5` (`16px` mobile / `20px` desktop)
- **Grid Gaps**: `gap-3 md:gap-4` (`12px` mobile / `16px` desktop)
- **Concentric Border Radius Rule**:
  - Όταν ένα inner element (π.χ. table/week header) ακουμπάει στις άκρες του outer container (0 padding), βάζουμε **`overflow-hidden`** στο outer container (`rounded-2xl overflow-hidden`) και **αφαιρούμε** το `rounded-*` από το inner element.
  - Όταν υπάρχει padding ανάμεσά τους, εφαρμόζουμε `Inner Radius = Outer Radius - Padding` (π.χ. outer `rounded-2xl` `16px` + `p-1` `4px` → inner `rounded-xl` `12px`).
- **Shadows**:
  - Οι επιφάνειες (κάρτες, dialogs, popover) δεν έχουν περίγραμμα. Τη θέση του παίρνει ελαφριά σκιά (`--shadow`) και στο Light και στο Dark.
  - Τα gridlines μένουν: γραμμές γραφημάτων (`CartesianGrid`) και διαχωριστικά γραμμών σε πίνακες και λίστες, με `var(--border-default)`.

---

## 5. Core Components Specification

### A. Top 4 Hero KPI Cards (Bento Grid)
- **Grid**: `grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4`
- **Metrics**:
  1. `Καθαρά Έσοδα` (€)
  2. `Καθαρό Ωρομίσθιο` (€/h)
  3. `Παραγγελίες / Ώρα`
  4. `Μέσο Tip / Παρ.` (€)
- **Structure**:
  - Top row: Label (`text-xs font-medium text-secondary truncate`) + διακριτικό Phosphor icon (`16px`, `text-muted`).
  - Middle: Hero Number (`tabular-nums`, muted decimals & `€`).
  - Bottom: Tinted Delta Pill (`↗ +12,4%` ή `↘ -3,1%`, `rounded-full px-2 py-0.5 text-xs font-medium`) + `vs προηγ. περίοδο` (`text-[11px] text-muted`, hidden σε πολύ στενό mobile αν δεν χωράει).

### B. Segmented Progress / Goal Card (π.χ. Μηνιαίος Στόχος Εσόδων)
- **Header**: Τίτλος (`Μηνιαίος Στόχος`) αριστερά + απόλυτο κλάσμα (`1.320€ / 2.000€` σε `tabular-nums`) δεξιά.
- **Narrative Insight**: 1 γραμμή σε φυσική γλώσσα (`text-sm text-secondary`), π.χ. *«Σε ρυθμό να πιάσεις τον στόχο 3 μέρες νωρίτερα»*.
- **Hairline Divider**: `border-t border-[var(--border-default)] my-3`.
- **Metric Row**: Μεγάλο ποσοστό (`66%`) + Delta Pill.
- **Segmented Bar**:
  - Desktop: `28–32` κάθετες μπάρες (`rounded-[3px]`, `h-8`).
  - Mobile: `20` κάθετες μπάρες (για αποφυγή moiré/οπτικού θορύβου).
  - Filled: `bg-[var(--accent-primary)]`, Unfilled: `bg-[var(--bg-subtle)]`.

### C. Forms & Quick-Select Day Type Tiles (`WorkLogPage.tsx`)
- Καθαρή standard φόρμα μέσα σε `bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-4 md:p-5`.
- **Quick-Select Day Type Tiles**: 3 ισομεγέθη tiles σε row (`grid-cols-3 gap-2.5`):
  - `Κανονική` | `Αργία` | `Ρεπό`
  - Active tile: `border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium` με filled icon.
  - Inactive tile: `border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]`.
- **Inputs**: Clean `rounded-xl`, `bg-[var(--bg-subtle)]` ή `bg-[var(--bg-surface)]` με `1px solid var(--border-default)`, `tabular-nums`, `inputMode="decimal"` για αριθμητικά πεδία.

### D. Charts (Recharts)
- **No Over-Smoothed Splines**: Χρήση `type="monotone"` με συγκρατημένη καμπύλη ή clean vertical bar charts.
- **Single-Point Guard**: Όταν υπάρχει 1 σημείο (π.χ. Ημερήσια προβολή), `dot={{ r: 4 }}` υποχρεωτικά.
- **Axes**: Ευανάγνωστα labels (`var(--text-muted)`), `minTickGap={24}` για ετήσιες προβολές, καθαρό tooltip σε `var(--bg-surface)` με `1px` border και `tabular-nums`.

---

## 6. Iconography & Accessibility Rules

- **Icons**: Αποκλειστικά `@phosphor-icons/react`.
  - Default stroke: `weight="regular"` (`18px–20px`).
  - Active nav / selected state: `weight="fill"`.
- **Contrast**: Όλα τα κείμενα πρέπει να τηρούν τουλάχιστον **WCAG AA (`4.5:1`)** (προσοχή σε headers όπως `2026-W49` να έχουν πάντα contrast token και ποτέ dark-on-dark).
- **Hit Targets**: Κάθε διαδραστικό εικονίδιο (π.χ. `...`, theme toggle, close modal) έχει minimum clickable area `36x36px` σε desktop και `44x44px` σε mobile.
- **Theme Persistence**: Το Light/Dark toggle αποθηκεύεται στο `localStorage` (`deliverylog-theme`) με default `system` και χωρίς flash (FOUC) στο load.