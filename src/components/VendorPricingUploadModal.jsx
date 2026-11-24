import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  X,
  Trash2,
  Plus,
  ArrowRight,
  RefreshCw,
  Calculator,
  Search,
  Building2,
  Tag,
  DollarSign
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatINR } from '../utils/formatters';

const POPULAR_VENDORS = [
  'Microsoft',
  'Google',
  'Veeam',
  'Sophos',
  'Cisco',
  'Adobe',
  'Zoom',
  'AWS',
  'SentinelOne',
  'Acronis',
  'CrowdStrike',
  'Fortinet'
];

export default function VendorPricingUploadModal({
  isOpen,
  onClose,
  onSuccess,
  availableCategories = []
}) {
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractedData, setExtractedData] = useState(null);
  const [selectedVendor, setSelectedVendor] = useState('');
  const [isCustomVendor, setIsCustomVendor] = useState(false);
  const [items, setItems] = useState([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [bulkMarkup, setBulkMarkup] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [importing, setImporting] = useState(false);
  const [usdRate, setUsdRate] = useState(86.5);
  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileSelected(e.target.files[0]);
    }
  };

  const handleFileSelected = async (selectedFile) => {
    setFile(selectedFile);
    setExtracting(true);
    setExtractedData(null);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/pricing/upload-sheet', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-file-name': encodeURIComponent(selectedFile.name)
        },
        body: selectedFile
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Upload failed with status ${response.status}`);
      }

      const data = await response.json();
      setExtractedData(data);
      setSelectedVendor(data.detectedVendor || 'General Vendor');
      setItems(data.items || []);

      if (data.items?.length === 0) {
        toast.error('No products could be extracted from this sheet. Please check the sheet structure.');
      } else {
        toast.success(`Identified vendor "${data.detectedVendor}" with ${data.totalItems} products!`);
      }
    } catch (err) {
      console.error('Extraction error:', err);
      toast.error(err.message || 'Failed to extract vendor sheet');
    } finally {
      setExtracting(false);
    }
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) => {
      const next = [...prev];
      const item = { ...next[index], [field]: value };

      if (field === 'purchase_cost' || field === 'sales_cost' || field === 'erp_price') {
        const purchase = parseFloat(field === 'purchase_cost' ? value : item.purchase_cost) || 0;
        const sales = parseFloat(field === 'sales_cost' || field === 'erp_price' ? value : item.sales_cost || item.erp_price) || 0;

        if (field === 'sales_cost') item.erp_price = value;
        if (field === 'erp_price') item.sales_cost = value;

        if (sales > 0 && purchase > 0) {
          item.margin_percent = Math.round(((sales - purchase) / sales) * 1000) / 10;
        } else if (purchase === 0 && sales > 0) {
          item.margin_percent = 100;
        } else {
          item.margin_percent = 0;
        }
      }

      next[index] = item;
      return next;
    });
  };

  const handleDeleteItem = (index) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
    toast.success('Removed product from import list');
  };

  const handleAddItem = () => {
    const newItem = {
      vendor: selectedVendor || 'General Vendor',
      product_name: '',
      service_category: bulkCategory || availableCategories[0] || 'Software & Services',
      purchase_cost: 0,
      sales_cost: 0,
      erp_price: 0,
      list_price: 0,
      margin_percent: 0,
      description: 'Manually added'
    };
    setItems((prev) => [newItem, ...prev]);
  };

  const handleApplyBulkMarkup = () => {
    const markupPct = parseFloat(bulkMarkup);
    if (isNaN(markupPct) || markupPct <= 0) {
      toast.error('Please enter a valid markup percentage (e.g. 25)');
      return;
    }

    setItems((prev) =>
      prev.map((item) => {
        const purchase = parseFloat(item.purchase_cost) || 0;
        if (purchase <= 0) return item;
        const newSales = Math.round(purchase * (1 + markupPct / 100));
        const margin = Math.round(((newSales - purchase) / newSales) * 1000) / 10;
        return {
          ...item,
          sales_cost: newSales,
          erp_price: newSales,
          list_price: Math.max(item.list_price || 0, newSales),
          margin_percent: margin
        };
      })
    );
    toast.success(`Applied +${markupPct}% markup to all products!`);
  };

  const handleApplyBulkCategory = () => {
    if (!bulkCategory) return;
    setItems((prev) => prev.map((item) => ({ ...item, service_category: bulkCategory })));
    toast.success(`Set category "${bulkCategory}" for all products!`);
  };

  const handleConvertToInr = () => {
    setItems((prev) =>
      prev.map((item) => {
        const purchaseInr = Math.round((parseFloat(item.purchase_cost) || 0) * usdRate);
        const salesInr = Math.round((parseFloat(item.sales_cost) || 0) * usdRate);
        const erpInr = Math.round((parseFloat(item.erp_price) || 0) * usdRate);
        const listInr = Math.round((parseFloat(item.list_price) || 0) * usdRate);
        return {
          ...item,
          purchase_cost: purchaseInr,
          sales_cost: salesInr,
          erp_price: erpInr,
          list_price: listInr
        };
      })
    );
    toast.success(`Converted prices to INR using rate ₹${usdRate}/USD`);
  };

  const handleCommitImport = async () => {
    if (!items.length) {
      toast.error('No items to import.');
      return;
    }

    const invalid = items.some((i) => !i.product_name || i.product_name.trim().length < 2);
    if (invalid) {
      toast.error('Please ensure all items have a valid Product Name before importing.');
      return;
    }

    setImporting(true);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/pricing/bulk-import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          vendor: selectedVendor,
          items: items.map((i) => ({ ...i, vendor: selectedVendor })),
          updateExisting: true
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Bulk import failed with status ${response.status}`);
      }

      const res = await response.json();
      toast.success(res.message || 'Successfully imported vendor pricing!');
      onSuccess?.();
      onClose();
    } catch (err) {
      console.error('Import error:', err);
      toast.error(err.message || 'Failed to complete import');
    } finally {
      setImporting(false);
    }
  };

  const filteredItems = items.filter(
    (item) =>
      !searchFilter ||
      (item.product_name || '').toLowerCase().includes(searchFilter.toLowerCase()) ||
      (item.service_category || '').toLowerCase().includes(searchFilter.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn">
      <div className="glass-card w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl shadow-2xl border border-[var(--glass-border)] bg-[var(--card-bg)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--glass-border)] bg-[var(--surface-color)]/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-black text-[var(--text-primary)] flex items-center gap-2">
                Smart Vendor Pricing Sheet Upload
                <span className="glass-pill glass-pill-primary text-[10px] uppercase tracking-wider font-extrabold">
                  AI Extractor
                </span>
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Automatically identifies vendor identity, product catalogs, purchase costs, and calculates ERP margins.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--glass-hover)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Upload Dropzone (shown if no items extracted yet or user wants to re-upload) */}
          {!extractedData && (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-10 flex flex-col items-center justify-center text-center cursor-pointer transition-all duration-200 ${
                isDragging
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 scale-[1.01]'
                  : 'border-[var(--glass-border)] hover:border-[var(--accent-primary)]/60 bg-[var(--glass-surface)] hover:bg-[var(--glass-hover)]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt,.pdf,.docx,.json"
                onChange={handleFileChange}
                className="hidden"
              />
              <div className="w-16 h-16 rounded-2xl bg-[var(--accent-primary)]/10 flex items-center justify-center text-[var(--accent-primary)] mb-4">
                <UploadCloud className="w-8 h-8" />
              </div>
              <h4 className="text-base font-bold text-[var(--text-primary)] mb-1">
                Drop your vendor pricing sheet here, or browse
              </h4>
              <p className="text-xs text-[var(--text-muted)] max-w-md mb-4">
                Upload price lists from Microsoft CSP, Google Workspace, Sophos, Veeam, Cisco, Adobe, or AWS.
                Supports Excel (.xlsx, .xls), CSV, TSV, PDF, and text grids up to 25 MB.
              </p>
              <div className="flex items-center gap-2">
                <span className="glass-pill text-[11px] font-semibold">.XLSX / .CSV</span>
                <span className="glass-pill text-[11px] font-semibold">PDF Price Lists</span>
                <span className="glass-pill text-[11px] font-semibold">Auto-Vendor Match</span>
              </div>
            </div>
          )}

          {/* Loading / Extraction State */}
          {extracting && (
            <div className="p-10 flex flex-col items-center justify-center text-center space-y-4">
              <RefreshCw className="w-10 h-10 text-[var(--accent-primary)] animate-spin" />
              <div>
                <h4 className="text-base font-bold text-[var(--text-primary)]">
                  Analyzing Vendor Sheet with AI Intelligence...
                </h4>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Detecting vendor fingerprint, mapping product columns, extracting procurement costs & margins...
                </p>
              </div>
            </div>
          )}

          {/* Extracted Data Review Area */}
          {extractedData && (
            <div className="space-y-6 animate-fadeIn">
              {/* Intelligence Summary Banner */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-xl glass-panel border border-[var(--glass-border)]">
                {/* Detected Vendor */}
                <div className="space-y-1">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-[var(--accent-primary)]" />
                    Detected Vendor
                  </span>
                  {!isCustomVendor ? (
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedVendor}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setIsCustomVendor(true);
                            setSelectedVendor('');
                          } else {
                            setSelectedVendor(e.target.value);
                          }
                        }}
                        className="input-field !py-1 !text-sm font-black w-full"
                      >
                        {POPULAR_VENDORS.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                        {!POPULAR_VENDORS.includes(selectedVendor) && selectedVendor && (
                          <option value={selectedVendor}>{selectedVendor}</option>
                        )}
                        <option value="__custom__">+ Enter Custom Vendor</option>
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        value={selectedVendor}
                        onChange={(e) => setSelectedVendor(e.target.value)}
                        placeholder="Vendor name"
                        className="input-field !py-1 !text-sm font-bold w-full"
                      />
                      <button
                        onClick={() => setIsCustomVendor(false)}
                        className="text-[10px] text-[var(--accent-primary)] font-bold px-1"
                      >
                        List
                      </button>
                    </div>
                  )}
                  <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {extractedData.confidence} confidence fingerprint
                  </span>
                </div>

                {/* Products Extracted */}
                <div className="space-y-1">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider flex items-center gap-1">
                    <Tag className="w-3 h-3 text-[var(--accent-primary)]" />
                    Catalog Products
                  </span>
                  <div className="text-xl font-black text-[var(--text-primary)]">
                    {items.length} <span className="text-xs font-semibold text-[var(--text-muted)]">items</span>
                  </div>
                  <span className="text-[10px] text-[var(--text-muted)] truncate block">
                    Source: {extractedData.fileName}
                  </span>
                </div>

                {/* Average Margin */}
                <div className="space-y-1">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider flex items-center gap-1">
                    <Calculator className="w-3 h-3 text-[var(--accent-primary)]" />
                    Avg Sheet Margin
                  </span>
                  <div className="text-xl font-black text-emerald-400">
                    +{extractedData.averageMargin}%
                  </div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Target ERP Baseline: 20%
                  </span>
                </div>

                {/* Currency & File Controls */}
                <div className="space-y-1.5 flex flex-col justify-center">
                  <span className="text-[10px] font-extrabold uppercase text-[var(--text-muted)] tracking-wider flex items-center gap-1">
                    <DollarSign className="w-3 h-3 text-[var(--accent-primary)]" />
                    Currency ({extractedData.currency})
                  </span>
                  {extractedData.currency !== 'INR' ? (
                    <button
                      onClick={handleConvertToInr}
                      className="btn-secondary !py-1 !px-2.5 !rounded-lg text-xs font-bold text-amber-400 flex items-center gap-1"
                    >
                      Convert to INR (₹{usdRate}/$)
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-emerald-400">Standard INR (₹)</span>
                  )}
                  <button
                    onClick={() => {
                      setExtractedData(null);
                      setItems([]);
                    }}
                    className="text-[10px] text-[var(--accent-primary)] hover:underline font-bold text-left cursor-pointer"
                  >
                    ← Upload different sheet
                  </button>
                </div>
              </div>

              {/* Bulk Actions & Table Filter Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface-color)]/30 border border-[var(--glass-border)]">
                {/* Search */}
                <div className="relative min-w-[220px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Search extracted products..."
                    className="input-field !pl-8 !py-1 !text-xs w-full"
                  />
                </div>

                {/* Bulk Markup Calculator */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-muted)] font-bold">Apply Markup:</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={bulkMarkup}
                      onChange={(e) => setBulkMarkup(e.target.value)}
                      placeholder="25"
                      className="input-field !py-1 !px-2 !text-xs w-16 text-center font-bold"
                    />
                    <span className="text-xs text-[var(--text-muted)] font-bold">%</span>
                    <button
                      type="button"
                      onClick={handleApplyBulkMarkup}
                      className="btn-secondary !py-1 !px-2.5 !rounded-lg text-xs font-bold"
                    >
                      Apply
                    </button>
                  </div>
                </div>

                {/* Bulk Service Plan Category */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-muted)] font-bold">Category:</span>
                  <select
                    value={bulkCategory}
                    onChange={(e) => setBulkCategory(e.target.value)}
                    className="input-field !py-1 !text-xs font-medium max-w-[160px]"
                  >
                    <option value="">Select Category...</option>
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleApplyBulkCategory}
                    disabled={!bulkCategory}
                    className="btn-secondary !py-1 !px-2.5 !rounded-lg text-xs font-bold disabled:opacity-50"
                  >
                    Set All
                  </button>
                </div>

                {/* Add Row Button */}
                <button
                  onClick={handleAddItem}
                  className="btn-secondary !py-1 !px-3 !rounded-lg text-xs font-bold flex items-center gap-1 text-[var(--accent-primary)] ml-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Product</span>
                </button>
              </div>

              {/* Editable Review Table */}
              <div className="rounded-xl border border-[var(--glass-border)] overflow-hidden">
                <div className="max-h-[380px] overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--surface-color)] text-[var(--text-muted)] font-black uppercase text-[10px] tracking-wider sticky top-0 z-10 border-b border-[var(--glass-border)]">
                      <tr>
                        <th className="py-2.5 px-3">Product Name</th>
                        <th className="py-2.5 px-3 w-44">Service Category</th>
                        <th className="py-2.5 px-3 w-28 text-right">Purchase Cost (₹)</th>
                        <th className="py-2.5 px-3 w-28 text-right">ERP Price (₹)</th>
                        <th className="py-2.5 px-3 w-24 text-center">Margin %</th>
                        <th className="py-2.5 px-2 w-10 text-center"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--glass-border)]">
                      {filteredItems.map((item, idx) => {
                        const originalIdx = items.indexOf(item);
                        const margin = item.margin_percent || 0;
                        const marginBadgeClass =
                          margin >= 20
                            ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/30'
                            : margin >= 10
                            ? 'text-amber-400 bg-amber-400/10 border-amber-400/30'
                            : 'text-rose-400 bg-rose-400/10 border-rose-400/30';

                        return (
                          <tr
                            key={originalIdx}
                            className="hover:bg-[var(--glass-hover)] transition-colors group"
                          >
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={item.product_name}
                                onChange={(e) =>
                                  handleItemChange(originalIdx, 'product_name', e.target.value)
                                }
                                className="w-full bg-transparent border-b border-transparent focus:border-[var(--accent-primary)] outline-none py-1 font-semibold text-[var(--text-primary)]"
                                placeholder="Enter product name..."
                              />
                              {item.sku && (
                                <span className="text-[10px] text-[var(--text-muted)] block">
                                  SKU: {item.sku}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={item.service_category}
                                onChange={(e) =>
                                  handleItemChange(originalIdx, 'service_category', e.target.value)
                                }
                                className="w-full bg-transparent border-b border-transparent focus:border-[var(--accent-primary)] outline-none py-1 text-[var(--text-secondary)] font-medium"
                                placeholder="Service plan..."
                              />
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={item.purchase_cost}
                                onChange={(e) =>
                                  handleItemChange(originalIdx, 'purchase_cost', e.target.value)
                                }
                                className="w-full bg-transparent border-b border-transparent focus:border-[var(--accent-primary)] outline-none py-1 text-right font-mono font-bold text-[var(--text-primary)]"
                              />
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={item.erp_price || item.sales_cost}
                                onChange={(e) =>
                                  handleItemChange(originalIdx, 'erp_price', e.target.value)
                                }
                                className="w-full bg-transparent border-b border-transparent focus:border-[var(--accent-primary)] outline-none py-1 text-right font-mono font-bold text-amber-400"
                              />
                            </td>
                            <td className="py-1.5 px-3 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black border ${marginBadgeClass}`}
                              >
                                {margin > 0 ? `+${margin}%` : `${margin}%`}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <button
                                onClick={() => handleDeleteItem(originalIdx)}
                                className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-rose-400 transition-all"
                                title="Remove item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--glass-border)] bg-[var(--surface-color)]/50">
          <button
            onClick={onClose}
            className="btn-secondary !px-4 !py-2 !rounded-xl text-xs font-bold"
          >
            Cancel
          </button>

          {extractedData && (
            <div className="flex items-center gap-3">
              <span className="text-xs text-[var(--text-muted)]">
                Ready to import <strong className="text-[var(--text-primary)]">{items.length}</strong> products for{' '}
                <strong className="text-[var(--accent-primary)]">{selectedVendor}</strong>
              </span>
              <button
                onClick={handleCommitImport}
                disabled={importing || items.length === 0}
                className="btn-primary !px-5 !py-2 !rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg disabled:opacity-50"
              >
                {importing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Importing to Catalog...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Import {items.length} Products to Catalog</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

