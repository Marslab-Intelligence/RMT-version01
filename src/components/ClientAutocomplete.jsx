import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Search, User, Building, Mail, Phone, Check, Plus, AlertTriangle, Sparkles, X, ChevronDown, ShieldCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/**
 * Format Indian currency with Lakh / Crore representation
 */
const formatInr = (val) => {
  const n = Number(val) || 0;
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(2)} Lakh`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};

export default function ClientAutocomplete({
  value = '',
  onChange,
  onSelectClient,
  selectedClient = null,
  onClearSelectedClient,
  currentService = '',
  disabled = false,
  required = true,
  className = '',
}) {
  const { token } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value || '');
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);

  // Sync external value changes
  useEffect(() => {
    setQuery(value || '');
  }, [value]);

  // Fetch suggestions with debouncing
  const fetchSuggestions = useCallback(async (searchTerm) => {
    try {
      setLoading(true);
      const url = `/api/renewals/client-suggestions?q=${encodeURIComponent(searchTerm || '')}`;
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (res.ok) {
        const data = await res.json();
        setSuggestions(data.clients || []);
      }
    } catch (err) {
      console.error('[ClientAutocomplete] Error fetching suggestions:', err);
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Debounced query change
  useEffect(() => {
    if (!isOpen && !loading) return;
    const timer = setTimeout(() => {
      fetchSuggestions(query);
    }, 160);
    return () => clearTimeout(timer);
  }, [query, isOpen, fetchSuggestions]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInputChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    onChange(val);
    setIsOpen(true);
    setHighlightIndex(-1);
  };

  const handleSelect = (client) => {
    setQuery(client.client_name);
    onChange(client.client_name);
    if (onSelectClient) {
      onSelectClient(client);
    }
    setIsOpen(false);
  };

  const handleManualAdd = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    onChange(trimmed);
    if (onSelectClient) {
      onSelectClient({
        client_name: trimmed,
        is_manual: true,
      });
    }
    setIsOpen(false);
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev < suggestions.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIndex >= 0 && highlightIndex < suggestions.length) {
        handleSelect(suggestions[highlightIndex]);
      } else {
        handleManualAdd();
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  // Intelligence: check if this client already holds an active renewal for the currently selected service
  const duplicateContract = selectedClient?.active_contracts?.find((c) => {
    if (!currentService || !c.service) return false;
    const s1 = currentService.toLowerCase().trim();
    const s2 = c.service.toLowerCase().trim();
    return s1 === s2 || s1.includes(s2) || s2.includes(s1);
  });

  return (
    <div ref={containerRef} className="relative w-full space-y-2">
      {/* Search Input Container */}
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          name="client_name"
          required={required}
          disabled={disabled}
          value={query}
          onChange={handleInputChange}
          onFocus={() => {
            setIsOpen(true);
            if (suggestions.length === 0) fetchSuggestions(query);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type or select client name..."
          className={`input-field pr-10 ${className}`}
          autoComplete="off"
        />

        <div className="absolute right-3 flex items-center gap-1.5 pointer-events-auto">
          {loading && (
            <RefreshCw className="w-3.5 h-3.5 text-brand-500 animate-spin" />
          )}

          {query && !disabled && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onChange('');
                if (onClearSelectedClient) onClearSelectedClient();
                inputRef.current?.focus();
              }}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-0.5 rounded-full"
              title="Clear client name"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!isOpen) {
                setIsOpen(true);
                fetchSuggestions(query);
              } else {
                setIsOpen(false);
              }
            }}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
            tabIndex={-1}
          >
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Dropdown Menu */}
      {isOpen && (
        <div
          ref={dropdownRef}
          className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl bg-white/95 dark:bg-[#120f24]/95 backdrop-blur-xl border border-slate-200/90 dark:border-white/10 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150 max-h-[420px] flex flex-col"
        >
          {/* Header Bar: Status & Count */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-white/5 bg-slate-50/70 dark:bg-white/[0.03] flex items-center justify-between text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Building className="w-3.5 h-3.5 text-brand-500" />
              {suggestions.length} {suggestions.length === 1 ? 'Client' : 'Clients'} in Directory
            </span>
            <span className="text-[10px] text-slate-400">Scroll to view all or type to filter</span>
          </div>

          {/* Header Action: Add Manually */}
          {query.trim().length > 0 && (
            <div className="p-2 border-b border-slate-100 dark:border-white/5 bg-slate-50/50 dark:bg-white/[0.02]">
              <button
                type="button"
                onClick={handleManualAdd}
                className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between text-brand-600 dark:text-brand-400 hover:bg-brand-500/10 transition-colors"
              >
                <span className="flex items-center gap-2 truncate">
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Use custom client name: <strong className="text-slate-900 dark:text-white font-bold">"{query.trim()}"</strong></span>
                </span>
                <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">Manual</span>
              </button>
            </div>
          )}

          {/* Suggestions List */}
          <div className="overflow-y-auto custom-scrollbar flex-1 p-1.5 space-y-1">
            {suggestions.length > 0 ? (
              suggestions.map((client, index) => {
                const isSelected = selectedClient?.client_name?.toLowerCase() === client.client_name?.toLowerCase();
                const isHighlighted = highlightIndex === index;

                return (
                  <div
                    key={`${client.client_name}-${index}`}
                    onClick={() => handleSelect(client)}
                    onMouseEnter={() => setHighlightIndex(index)}
                    className={`px-3 py-2.5 rounded-lg cursor-pointer transition-colors flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-brand-500/15 border border-brand-500/30 text-brand-700 dark:text-brand-300'
                        : isHighlighted
                        ? 'bg-slate-100/80 dark:bg-white/10 text-slate-900 dark:text-white'
                        : 'hover:bg-slate-100/60 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs text-slate-900 dark:text-white truncate">
                          {client.client_name}
                        </span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-brand-500 shrink-0" />}
                      </div>

                      {/* Contact metadata */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {client.client_email && (
                          <span className="flex items-center gap-1 truncate max-w-[190px]">
                            <Mail className="w-3 h-3 shrink-0 opacity-70" />
                            {client.client_email}
                          </span>
                        )}
                        {client.contact_number && (
                          <span className="flex items-center gap-1 shrink-0">
                            <Phone className="w-3 h-3 shrink-0 opacity-70" />
                            {client.contact_number}
                          </span>
                        )}
                      </div>

                      {/* Services Preview */}
                      {client.active_contracts && client.active_contracts.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {client.active_contracts.slice(0, 3).map((c, i) => (
                            <span
                              key={i}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/60 dark:bg-white/10 text-slate-700 dark:text-slate-300 font-medium truncate max-w-[140px]"
                            >
                              {c.service}
                            </span>
                          ))}
                          {client.active_contracts.length > 3 && (
                            <span className="text-[10px] px-1 rounded bg-slate-200/40 dark:bg-white/5 text-slate-500">
                              +{client.active_contracts.length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Stats Badges */}
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      {client.active_renewals > 0 ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                          {client.active_renewals} active {client.active_renewals === 1 ? 'renewal' : 'renewals'}
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 whitespace-nowrap">
                          {client.total_renewals > 0 ? `${client.total_renewals} past` : 'New Profile'}
                        </span>
                      )}

                      {client.total_value > 0 && (
                        <span className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-400">
                          {formatInr(client.total_value)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : !loading ? (
              <div className="p-4 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">No matching existing clients found.</p>
                {query.trim() && (
                  <button
                    type="button"
                    onClick={handleManualAdd}
                    className="mt-2 text-xs font-semibold text-brand-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Use "{query.trim()}" as a new client
                  </button>
                )}
              </div>
            ) : null}
          </div>

          {/* Footer note */}
          <div className="p-2 border-t border-slate-100 dark:border-white/5 bg-slate-50/70 dark:bg-white/[0.03] text-[10px] text-slate-500 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-brand-500" /> Auto-fills email, phone, address & defaults
            </span>
            <span>All fields remain editable</span>
          </div>
        </div>
      )}

      {/* Intelligence Card for Selected Client */}
      {selectedClient && selectedClient.client_name && !selectedClient.is_manual && (
        <div className="rounded-xl border border-brand-500/20 bg-brand-50/50 dark:bg-brand-950/20 p-3 space-y-2.5 animate-in fade-in duration-200">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center font-bold text-xs">
                <Building className="w-3.5 h-3.5" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {selectedClient.client_name}
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded flex items-center gap-0.5">
                    <ShieldCheck className="w-3 h-3" /> Auto-filled
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {selectedClient.active_renewals || 0} active renewals • {formatInr(selectedClient.total_value || 0)} total value
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (onClearSelectedClient) onClearSelectedClient();
              }}
              className="text-[10px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              Clear & edit manually
            </button>
          </div>

          {/* Duplicate Contract Warning */}
          {duplicateContract && (
            <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-start gap-2 text-amber-700 dark:text-amber-300 text-[11px]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <p className="font-semibold">
                  Active contract already exists for "{duplicateContract.service}"
                </p>
                <p className="text-[10px] text-amber-600/90 dark:text-amber-400/90">
                  Current renewal date: {duplicateContract.renewal_date || 'N/A'} (Status: {duplicateContract.status || 'Active'}).
                  Please verify to avoid creating an accidental duplicate renewal.
                </p>
              </div>
            </div>
          )}

          {/* Active Services List */}
          {selectedClient.active_contracts && selectedClient.active_contracts.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                Existing Active Services:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selectedClient.active_contracts.map((c, i) => (
                  <span
                    key={i}
                    className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/70 dark:bg-white/10 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10"
                    title={`Expires: ${c.renewal_date || 'N/A'}`}
                  >
                    {c.service}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

