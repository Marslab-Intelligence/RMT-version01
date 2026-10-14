import React, { createContext, useContext, useState, useCallback } from 'react';

const CeoContext = createContext(null);

export function generatePeriods(now = new Date()) {
  const y = now.getFullYear();
  const q = Math.floor(now.getMonth() / 3) + 1;
  const periods = [];
  
  // Current calendar quarter
  periods.push({ id: `Q${q} ${y}`, label: `Q${q} ${y} (Current)`, quarter: `Q${q}`, year: y });
  
  // Prior quarters
  for (let i = 1; i <= 3; i++) {
    let prevQ = q - i;
    let prevY = y;
    while (prevQ <= 0) {
      prevQ += 4;
      prevY -= 1;
    }
    periods.push({ id: `Q${prevQ} ${prevY}`, label: `Q${prevQ} ${prevY}`, quarter: `Q${prevQ}`, year: prevY });
  }

  // Upcoming quarter
  let nextQ = q + 1;
  let nextY = y;
  if (nextQ > 4) { nextQ = 1; nextY += 1; }
  periods.push({ id: `Q${nextQ} ${nextY}`, label: `Q${nextQ} ${nextY} (Upcoming)`, quarter: `Q${nextQ}`, year: nextY });

  // Fiscal Quarter (India FY starts April)
  const fq = (now.getMonth() >= 3) ? (Math.floor((now.getMonth() - 3) / 3) + 1) : 4;
  const fyYear = now.getMonth() >= 3 ? y : y - 1;
  periods.push({ id: `FQ${fq} ${fyYear}`, label: `FQ${fq} ${fyYear}-${(fyYear + 1).toString().slice(2)} (Fiscal)`, quarter: `FQ${fq}`, year: fyYear });

  periods.push({ id: `YTD ${y}`, label: `YTD ${y}`, quarter: 'YTD', year: y });
  return periods;
}

export const AVAILABLE_PERIODS = generatePeriods();

export function CeoProvider({ children }) {
  const periods = generatePeriods();
  const [selectedPeriod, setSelectedPeriod] = useState(periods[0].id);
  
  // Drill-down drawer state with navigation history stack
  const [drawerHistory, setDrawerHistory] = useState([]);
  const [drawerState, setDrawerState] = useState({
    isOpen: false,
    type: null, // 'department' | 'product' | 'service' | 'vendor' | 'renewal'
    id: null,
    title: '',
  });

  const openDrawer = useCallback((type, id, title = '') => {
    setDrawerState((current) => {
      if (current.isOpen && current.type && current.id) {
        setDrawerHistory((prev) => [...prev, { ...current }]);
      }
      return {
        isOpen: true,
        type,
        id,
        title: title || `${type.charAt(0).toUpperCase() + type.slice(1)} Detail`,
      };
    });
  }, []);

  const goBackDrawer = useCallback(() => {
    setDrawerHistory((prev) => {
      if (prev.length === 0) return prev;
      const nextHistory = [...prev];
      const previousState = nextHistory.pop();
      setDrawerState({ ...previousState, isOpen: true });
      return nextHistory;
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerState((prev) => ({ ...prev, isOpen: false }));
    setDrawerHistory([]);
  }, []);

  return (
    <CeoContext.Provider
      value={{
        selectedPeriod,
        setSelectedPeriod,
        availablePeriods: AVAILABLE_PERIODS,
        drawerState,
        drawerHistory,
        openDrawer,
        goBackDrawer,
        canGoBackDrawer: drawerHistory.length > 0,
        closeDrawer,
      }}
    >
      {children}
    </CeoContext.Provider>
  );
}

export function useCeo() {
  const context = useContext(CeoContext);
  if (!context) {
    throw new Error('useCeo must be used within a CeoProvider');
  }
  return context;
}
