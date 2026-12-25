# Travel Atlas · 旅迹

<p align="center">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

> A tactile, local-first personal travel atlas laid out on a sunlit natural oak tabletop — combining a **3D Cotton-Paper World Globe**, a **2D Watercolor China City Map (370 cities)**, **Museum-Grade Mitered Wood Photo Frames**, an open **Traveler's Grid Notebook**, and a **Cloth-Bound Traveler's Passport**. 100% offline-capable with zero cloud dependencies.

![3D Cotton-Paper World Globe](docs/screenshots/01-world-globe.png)

---

## Visual Preview

| 2D Watercolor China Map (370 Cities) | Traveler's Passport · Cloth Spines & Visa Stamps |
| :---: | :---: |
| ![China Map](docs/screenshots/02-china-map.png) | ![Traveler's Passport](docs/screenshots/04-passport-drawer.png) |

### Memory Room · Scrapbook Spread (45° Mitered Oak Frame × Traveler's Notebook × Frosted Vellum Map Pocket)

![Memory Room Scrapbook Spread](docs/screenshots/03-memory-room.png)

---

## Core Features

### 1. Dual-Scale Offline Cartography
- **3D Cotton-Paper World Globe (`Three.js` + `d3-geo`)**: Textured paper sphere, watercolor country illumination, beveled brass pushpins, animated golden flight arcs, and one-click camera reset.
- **China 370-City Watercolor Map (`HTML5 Canvas` + `TopoJSON`)**: Light up individual prefectural cities with custom watercolor tones, South China Sea inset map, dashed inter-city trails, and view reset.
- **Chronological Journey Replay**: Automatically steps through your travels year by year with vintage clipped-corner luggage tag / perforated ticket preview cards.

### 2. Museum-Grade Memory Room (3 Viewing Modes)
- **Scrapbook Spread**:
  - **Left**: 6 tactile physical frame styles (45° mitered White Oak & Black Walnut with contrasting corner splines and museum bevel mat, Washi-taped Polaroid, 35mm Film strip, Postmark Postcard, and Floating Acrylic) with a **180° 3D flip** to write backside photo diaries & EXIF details.
  - **Right**: Open saddle-leather Traveler's Notebook featuring a brass wire binder clip, stitched chapter bookmark tabs, a **frosted vellum archival map pocket** with semicircular thumb-notch, curved-arc vintage postmarks, tilted rubber date stamps, wrapping epigraphs, and a handwritten-style journal.
- **3D Spatial Corridor**: Perspective photo corridor with smooth wheel, keyboard, and click navigation.
- **Focus Loupe Lightbox**: Custom warm brass zoom slider and one-click high-resolution framed postcard PNG export.

### 3. Traveler's Passport & Archive Ledger
- Automatically tracks illuminated countries, Chinese cities, cumulative great-circle travel distance (Haversine), and your **Geographical Four Extremes** (North/South latitude & East/West longitude).
- **Journey Volumes Shelf**: Displays each illuminated destination as an interactive **3D cloth-bound book spine** with a left-edge tick ruler — hover to pull out a volume and click to step directly into its Memory Room.
- **Perforated Visa & Stamp Ledger**: Vintage scalloped-edge postage stamp tiles paired with curved-arc sepia postmarks.

### 4. Local-First Privacy & Tactile Foley Audio
- **100% Local Storage**: All photos, thumbnails, and journal notes live strictly inside your browser's `IndexedDB` — nothing is uploaded to any server.
- **EXIF GPS Auto-Matching**: Drag and drop travel photos directly onto the map to parse EXIF GPS coordinates locally, match the country or Chinese city automatically, and illuminate the region.
- **Full Backup & Sync**: Export/import complete `.atlas.zip` archives or sync directly with a local folder via the File System Access API.
- **Procedural Web Audio Foley**: Synthesized page flips, brass clicks, paper ticks, and illumination chimes generated locally (toggleable at any time).

---

## Controls & Shortcuts

| Action / Shortcut | Description |
| :--- | :--- |
| `Drag & drop photos` | Parse EXIF GPS locally to auto-locate regions and batch-import memories |
| `Double-click China` (3D Globe) | Unfold the 2D 370-city watercolor China map |
| `Click a region` | Open the washi-taped Region Anchor Card to change status, watercolor tone, or enter the Memory Room |
| `Paintbrush icon` (top-right) | Toggle Bulk Watercolor Paint mode for rapid multi-region marking |
| `Ctrl + K` / `Cmd + K` | Open the Search Compass to jump smoothly to any country or Chinese city |
| `M` | Toggle between `3D World` and `China Map` views |
| `F` or `Double-click frame` | Flip the hero photo frame 180° to view/edit backside story, date, weather & companions |
| `←` / `→` or `Mouse Wheel` | Step through photos with cotton-paper page-turn transitions |
| `Double-click frame swatch` | Apply that frame style to every photo in the current destination |
| `Esc` | Dismiss active panels/modals or glide back out of the Memory Room to the map |

---

## Tech Stack

| Category | Technologies |
| :--- | :--- |
| Framework & Tooling | React 19 + TypeScript 5.8 + Vite 6 |
| 3D & 2D Rendering | Three.js (3D Paper Globe) + HTML5 Canvas (2D China Watercolor Map) |
| Cartography & Geo Data | `d3-geo` + `topojson-client` (bundled offline `world-countries.topo.json` & `china-cities.topo.json`) |
| State & Persistence | Zustand + IndexedDB (full-res/thumbnail Blob storage & region metadata) |
| EXIF & Archiving | `exifr` (local EXIF/GPS extraction) + `fflate` (`.atlas.zip` export/import) |
| Icons & Audio | `lucide-react` + Native Web Audio API procedural foley synthesizer |

---

## Quick Start

### Prerequisites
- Node.js `>= 18` (20+ recommended)

### Run Locally

```bash
# Install dependencies
npm install

# Start local dev server (default port 5175)
npm run dev

# Typecheck and build for production
npm run build

# Preview production build
npm run preview
```

Open `http://localhost:5175/` to start illuminating your travel atlas.

> **Privacy Note**: This repository contains only the application source code, offline vector base maps (`public/geo/`), and README showcase screenshots (`docs/screenshots/`). **No personal travel photos, videos, or private journals are included** (`public/memories/` is excluded via `.gitignore`). After cloning, build your own archive locally by dragging photos into the app or restoring a `.atlas.zip` backup.

---

## Project Structure

```text
travel-atlas/
├── docs/screenshots/          # README UI showcase screenshots
├── public/
│   └── geo/                   # Offline world countries & China cities TopoJSON vector maps
├── src/
│   ├── audio/                 # Procedural Web Audio paper/brass foley synthesizer
│   ├── components/            # Globe stage, China map, Memory Room, PhotoFrame, Passport, Timeline, etc.
│   ├── engine/                # Three.js WorldGlobe3D, 2D ChinaMap2D, geoLoader & wood texture generator
│   ├── hooks/                 # IndexedDB Blob URL hook
│   ├── storage/               # IndexedDB, .atlas.zip backup, local folder sync & preset loader
│   ├── store/                 # Zustand application store
│   ├── styles/                # Oak tabletop, Traveler's Notebook, physical frames & Passport CSS
│   └── types/                 # Core TypeScript domain types
├── index.html
├── package.json
└── vite.config.ts
```
