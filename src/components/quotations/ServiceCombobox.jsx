import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, ChevronDown, Check, Sparkles, Box, ShieldCheck, Cloud, Server, Wrench, Laptop, X, ArrowRight } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';

const CATEGORY_ICONS = {
  'Software': Box,
  'Cloud Infrastructure': Cloud,
  'Cybersecurity': ShieldCheck,
  'Managed Service / SLA': Server,
  'Hardware': Laptop,
  'Professional Services': Wrench
};

export default function ServiceCombobox({
  value = '',
  onChange,
  onSelectService,
  catalogServices = [],
  clientServices = [],
  clientName = '',
  placeholder = 'Service / Product Name (e.g. AWS Cloud Services)',
  className = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen) {
      // Prepopulate search with current value if empty, or start empty for full browse
      setTimeout(() => {
        if (searchInputRef.current) {
          searchInputRef.current.focus();
        }
      }, 50);
    } else {
      setSearch('');
      setSelectedCategory('All');
    }
  }, [isOpen]);

  // Categories present in catalog
  const categories = useMemo(() => {
    const set = new Set(['All']);
    catalogServices.forEach(s => {
      if (s.category) set.add(s.category);
    });
    return Array.from(set);
  }, [catalogServices]);

  // Filter client-specific services
  const filteredClientServices = useMemo(() => {
    if (!clientServices || clientServices.length === 0) return [];
    return clientServices.filter(cs => {
      const name = (cs.service || cs.name || '').toLowerCase();
      const product = (cs.product || '').toLowerCase();
      const s = search.toLowerCase().trim();
      const matchesSearch = !s || name.includes(s) || product.includes(s);
      const matchesCat = selectedCategory === 'All' || (cs.category && cs.category === selectedCategory);
      return matchesSearch && matchesCat;
    });
  }, [clientServices, search, selectedCategory]);

  // Filter full catalog services
  const filteredCatalogServices = useMemo(() => {
    if (!catalogServices || catalogServices.length === 0) return [];
    return catalogServices.filter(cs => {
      const name = (cs.name || '').toLowerCase();
      const vendor = (cs.vendor || '').toLowerCase();
      const category = (cs.category || '').toLowerCase();
      const desc = (cs.description || '').toLowerCase();
      const s = search.toLowerCase().trim();
      const matchesSearch = !s || name.includes(s) || vendor.includes(s) || category.includes(s) || desc.includes(s);
      const matchesCat = selectedCategory === 'All' || cs.category === selectedCategory;
      return matchesSearch && matchesCat;
    });
  }, [catalogServices, search, selectedCategory]);

  const handleSelect = (serviceItem) => {
    if (onSelectService) {
      onSelectService(serviceItem);
    } else if (onChange) {
      onChange(serviceItem.name);
    }
    setIsOpen(false);
  };

  const handleCustomUse = () => {
    const customName = search.trim() || value.trim();
    if (customName && onChange) {
      onChange(customName);
    }
    setIsOpen(false);
  };

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      {/* Primary Display / Edit Input */}
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            if (onChange) onChange(e.target.value);
          }}
          onFocus={() => {
            if (!isOpen) setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full pl-2.5 pr-8 py-1.5 text-xs font-bold rounded-lg bg-surface-50 dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-surface-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-brand-500 shadow-2xs transition-all"
        />
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 rounded transition-colors cursor-pointer"
          title="Browse all services and auto-fill details"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180 text-brand-600 dark:text-brand-400' : ''}`} />
        </button>
      </div>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 w-[380px] sm:w-[480px] max-w-[90vw] bg-white dark:bg-surface-850 border border-surface-200 dark:border-surface-700 rounded-xl shadow-2xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          
          {/* Header & Search Bar */}
          <div className="p-2.5 border-b border-surface-100 dark:border-surface-750 bg-surface-50/70 dark:bg-surface-800/80 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-surface-600 dark:text-surface-300">
              <span className="flex items-center gap-1.5 text-brand-600 dark:text-brand-400">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Select Service (Auto-Fills All Fields)</span>
              </span>
              <span className="text-[10px] bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-purple-300 px-2 py-0.5 rounded-full font-mono font-semibold border border-brand-200/50 dark:border-brand-800/50">
                {filteredCatalogServices.length + filteredClientServices.length} available
              </span>
            </div>

            {/* Dedicated Search Input */}
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-2.5 text-surface-400 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filteredClientServices.length > 0) {
                      handleSelect(filteredClientServices[0]);
                    } else if (filteredCatalogServices.length > 0) {
                      handleSelect(filteredCatalogServices[0]);
                    } else {
                      handleCustomUse();
                    }
                  } else if (e.key === 'Escape') {
                    setIsOpen(false);
                  }
                }}
                placeholder="Search by service name, vendor, scope, or rate..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-lg text-surface-900 dark:text-white placeholder-surface-400 focus:outline-none focus:ring-1 focus:ring-brand-500 shadow-2xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 text-surface-400 hover:text-surface-600 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none text-[10px]">
              {categories.slice(0, 6).map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2 py-0.5 rounded-md font-semibold shrink-0 transition-colors ${
                    selectedCategory === cat
                      ? 'bg-brand-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-600 border border-surface-200/60 dark:border-surface-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Results List */}
          <div className="max-h-[300px] overflow-y-auto divide-y divide-surface-100 dark:divide-surface-750/50">
            
            {/* 1. Client's Active Renewal Services (if any) */}
            {filteredClientServices.length > 0 && (
              <div className="bg-amber-50/30 dark:bg-amber-950/20">
                <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/40 text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center justify-between">
                  <span>⚡ Active Contracts for {clientName || 'Client'}</span>
                  <span>({filteredClientServices.length})</span>
                </div>
                {filteredClientServices.map(svc => {
                  const unitRate = parseFloat(svc.sales_cost || svc.value || 0);
                  const isSelected = value.trim().toLowerCase() === (svc.service || '').trim().toLowerCase();
                  return (
                    <button
                      key={`client_svc_${svc.id}`}
                      type="button"
                      onClick={() => handleSelect({
                        name: svc.service,
                        description: svc.description || `Contract renewal for ${svc.service} - Ref #${svc.unique_id || svc.id}`,
                        category: svc.category || 'Software',
                        hsnSac: '998315',
                        unitRate,
                        taxPercent: 18,
                        vendor: svc.vendor || ''
                      })}
                      className={`w-full text-left p-2.5 transition-colors hover:bg-amber-100/60 dark:hover:bg-amber-900/40 flex items-start justify-between gap-2 cursor-pointer ${
                        isSelected ? 'bg-amber-100/40 dark:bg-amber-900/30' : ''
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-surface-900 dark:text-white truncate">
                            {svc.service}
                          </span>
                          {svc.vendor && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 font-medium">
                              {svc.vendor}
                            </span>
                          )}
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-200/60 dark:bg-amber-800/60 text-amber-800 dark:text-amber-200 font-bold">
                            Active Contract
                          </span>
                        </div>
                        {svc.product && (
                          <div className="text-[10px] text-surface-500 dark:text-surface-400 truncate">
                            Plan: {svc.product}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(unitRate)}
                        </div>
                        <span className="text-[9px] text-surface-400">Auto-fill ↵</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 2. Full Catalog Products & Services */}
            {filteredCatalogServices.length > 0 ? (
              <div>
                {filteredClientServices.length > 0 && (
                  <div className="px-3 py-1.5 bg-surface-50 dark:bg-surface-800 border-b border-surface-200/50 dark:border-surface-700/50 text-[10px] font-black uppercase tracking-wider text-surface-500 flex items-center justify-between">
                    <span>📦 Full Services &amp; Product Catalog</span>
                    <span>({filteredCatalogServices.length})</span>
                  </div>
                )}
                {filteredCatalogServices.map(service => {
                  const Icon = CATEGORY_ICONS[service.category] || Box;
                  const isSelected = value.trim().toLowerCase() === service.name.trim().toLowerCase();
                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => handleSelect(service)}
                      className={`w-full text-left p-2.5 transition-colors hover:bg-brand-50/70 dark:hover:bg-brand-950/40 flex items-start justify-between gap-3 cursor-pointer group ${
                        isSelected ? 'bg-brand-50/40 dark:bg-brand-950/30' : ''
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Icon className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                          <span className="font-bold text-xs text-surface-900 dark:text-white group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                            {service.name}
                          </span>
                          {service.vendor && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-surface-100 dark:bg-surface-700 text-surface-600 dark:text-surface-300 font-medium">
                              {service.vendor}
                            </span>
                          )}
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-surface-100 dark:bg-surface-700/80 text-surface-500 font-mono">
                            SAC {service.hsnSac || '998315'}
                          </span>
                        </div>

                        {service.description && (
                          <p className="text-[10px] text-surface-500 dark:text-surface-400 line-clamp-1">
                            {service.description}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-mono font-black text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(service.unitRate)}
                        </div>
                        <div className="text-[9px] text-brand-600 dark:text-brand-400 font-bold opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-end gap-0.5">
                          <span>Auto-fill</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* No matching items in catalog */
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-surface-500 dark:text-surface-400">
                  No catalog services found matching <strong className="text-surface-800 dark:text-surface-200">"{search}"</strong>.
                </p>
                {search.trim() && (
                  <button
                    type="button"
                    onClick={handleCustomUse}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Use Custom Name: "{search}"</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Footer note */}
          <div className="p-2 bg-surface-50 dark:bg-surface-800 border-t border-surface-100 dark:border-surface-750 text-[10px] text-surface-500 flex items-center justify-between">
            <span>Tip: Selecting any service automatically populates scope, category, HSN/SAC, rate &amp; taxes.</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-xs text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 px-1.5 py-0.5 rounded cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
