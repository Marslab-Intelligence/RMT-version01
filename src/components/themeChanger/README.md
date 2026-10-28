# Theme Changer Component Library (React)

> Interactive, spring-physics UI components adapted from **Moxen Studio** (`moxen.cl`).  
> Author Attribution: `/* Sintonía · Moxen */`

---

## 📦 Components Overview

All components are located in [`src/components/themeChanger/`](file:///home/ranjith/RMT-version01/src/components/themeChanger) and can be imported directly:

```jsx
import {
  ThemeSwitch,
  ThemeSegmented,
  ThemeSlider,
  ThemeModePicker,
  ThemeAccentPicker,
  ThemeSaveStatus,
  ThemeMasterGroup,
  ThemeWindow,
  ThemeChangerStudio,
} from '@/components/themeChanger';
```

---

## 1. `SintoniaSwitch`
Spring-physics toggle switch with stretching thumb animation (`sn-estira`).

```jsx
<SintoniaSwitch
  label="Enable Automation"
  description="Automatically dispatch email reminders 30 days before expiration."
  checked={isEnabled}
  onChange={(checked) => setIsEnabled(checked)}
/>
```

### Props
- `checked` (boolean): Controlled toggle state.
- `defaultChecked` (boolean): Uncontrolled initial state.
- `onChange` (function): Callback returning `nextState: boolean`.
- `label` (string | ReactNode): Optional title text.
- `description` (string | ReactNode): Optional descriptive text.
- `disabled` (boolean): Disabled state.
- `ariaControls` (string): ID of dependent collapsible elements.

---

## 2. `SintoniaSegmented`
Sliding pill segmented control driven by spring physics with full keyboard arrow key navigation.

```jsx
<SintoniaSegmented
  label="Billing Frequency"
  value={frequency}
  onChange={setFrequency}
  options={[
    { id: 'monthly', label: 'Monthly' },
    { id: 'quarterly', label: 'Quarterly' },
    { id: 'yearly', label: 'Yearly' },
  ]}
/>
```

---

## 3. `SintoniaSlider`
Custom range track with live output indicator, end-point marks, and optional dynamic preview scaling.

```jsx
<SintoniaSlider
  label="Table Density & Text Scale"
  value={textScale}
  min={85}
  max={130}
  step={5}
  unit="%"
  onChange={setTextScale}
  showPreview={true}
/>
```

---

## 4. `SintoniaThemePicker`
Visual theme selector with miniature mockups and expanding circular ripple transition (`clip-path`).

```jsx
<SintoniaThemePicker
  label="Interface Theme"
  value={theme} // 'claro' | 'oscuro' | 'auto'
  onChange={setTheme}
  enableRipple={true}
/>
```

---

## 5. `SintoniaAccentPicker`
Palette swatches that dynamically animate `@property` CSS color variables across all components.

```jsx
<SintoniaAccentPicker
  label="Brand Accent"
  value={accent} // 'indigo' | 'violeta' | 'esmeralda' | 'ambar' | 'rosa' | 'grafito'
  onChange={(accentId, accentObj) => setAccent(accentId)}
/>
```

---

## 6. `SintoniaMasterGroup`
Master switch that smoothly folds and unfolds dependent settings rows using CSS grid animation.

```jsx
<SintoniaMasterGroup
  label="Master Feature Group"
  description="Turn on to configure granular sub-settings."
  enabled={isMasterEnabled}
  onChange={setIsMasterEnabled}
>
  <SintoniaSwitch label="Child Option 1" checked={opt1} onChange={setOpt1} />
  <SintoniaSwitch label="Child Option 2" checked={opt2} onChange={setOpt2} />
</SintoniaMasterGroup>
```

---

## 7. `SintoniaSaveStatus`
Floating auto-save indicator badge with idle, saving spinner, and saved SVG drawing checkmark.

```jsx
<SintoniaSaveStatus status="saving" /> {/* 'idle' | 'saving' | 'saved' */}
```

---

## 8. `SintoniaWindow`
Complete settings window with glassmorphism backdrop, glowing accent mesh spots, sliding spring tab highlight (`sn-resalte`), and mobile responsive layout.

```jsx
<SintoniaWindow
  title="Workspace Settings"
  tabs={tabs}
  activeTab={activeTab}
  onTabChange={setActiveTab}
  saveStatus={saveStatus}
  onReset={handleReset}
>
  {/* Panel children */}
</SintoniaWindow>
```

---

## 🎨 Theme Integration

All tokens in [`src/components/sintonia/sintonia.css`](file:///home/ranjith/RMT-version01/src/components/sintonia/sintonia.css) are mapped to the project's design tokens:
- `--sn-fondo` ➔ `var(--app-bg)`
- `--sn-vidrio` ➔ `var(--glass-bg)`
- `--sn-lateral` ➔ `var(--sidebar-bg)`
- `--sn-tinta` ➔ `var(--foreground)`
- `--sn-acento` ➔ `var(--brand)` / Dynamic Accent Palette

---

## ⚖️ License & Attribution
Component animations and styles are adapted from **Moxen Studio** (`moxen.cl`).  
Commercial and production use is fully permitted under the Moxen resource license.  
Attribution comment `/* Sintonía · Moxen */` is preserved in source files.
