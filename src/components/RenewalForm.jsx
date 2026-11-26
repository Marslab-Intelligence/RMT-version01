import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { X, Lock, Save, Edit3, Calendar, Building2, Loader2, Tag } from 'lucide-react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import GlassSelect from './GlassSelect';
import { useDomain } from '../context/DomainContext';
import CustomDetails, { saveDomainDetails, useDomainDetails } from './domain/CustomDetails';
import GlassDatePicker from './GlassDatePicker';
import ClientAutocomplete from './ClientAutocomplete';

const SUB_SERVICES = {};

export default function RenewalForm({ 
  onClose, 
  onSuccess, 
  editData = null, 
  initialDepartmentId = null, 
  initialCategoryId = null 
}) {
  const { token, user } = useAuth();
  const isSuperAdmin = user?.role === 'super_admin';
  const isDeptAdmin = user?.role === 'dept_admin';
  const isUser = user?.role === 'user';
  const isAdmin = isSuperAdmin || isDeptAdmin;

  const defaultDeptId = editData?.department_id 
    ? String(editData.department_id) 
    : (initialDepartmentId 
        ? String(initialDepartmentId) 
        : (!isSuperAdmin && user?.departmentId ? String(user.departmentId) : ''));

  const defaultCatId = editData?.category_id 
    ? String(editData.category_id) 
    : (initialCategoryId 
        ? String(initialCategoryId) 
        : '');

  const [departments, setDepartments] = useState([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);
  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [addingService, setAddingService] = useState(false);
  const [newServiceName, setNewServiceName] = useState('');
  const [creatingService, setCreatingService] = useState(false);

  const [loading, setLoading] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const { terms } = useDomain();
  const [dd] = useDomainDetails(editData?.id);
  const [domainValue, setDomainValue] = useState(null);
  const datePickerRef = useRef(null);

  const handleNativeDateSelect = (e) => {
    const val = e.target.value;
    if (!val) return;
    const [year, month, day] = val.split('-');
    setFormData({ ...formData, renewal_date: `${day}/${month}/${year}` });
  };

  const formatDateForInput = (dateStr) => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return '';
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const year = date.getFullYear();
      return `${day}/${month}/${year}`;
    } catch (e) {
      return '';
    }
  };

  const parseServiceValue = (serviceStr) => {
    if (!serviceStr) return { main: "", subs: [] };
    const match = serviceStr.match(/^([^(]+)\(([^)]+)\)$/);
    if (match) {
      const main = match[1].trim();
      const subs = match[2].split(',').map(s => s.trim());
      return { main, subs };
    }
    return { main: serviceStr.trim(), subs: [] };
  };

  const initialService = parseServiceValue(editData?.service || '');
  const [selectedMainService, setSelectedMainService] = useState(initialService.main);
  const [selectedSubServices, setSelectedSubServices] = useState(initialService.subs);

  const [formData, setFormData] = useState({
    client_name: editData?.client_name || '',
    service: editData?.service || '',
    department_id: defaultDeptId,
    category_id: defaultCatId,
    renewal_date: editData?.renewal_date ? formatDateForInput(editData.renewal_date) : '',
    value: editData?.value || '',
    owner: editData?.owner || '',
    client_email: editData?.client_email || '',
    sales_email: editData?.sales_email || '',
    contact_number: editData?.contact_number || '',
    contact_person: editData?.contact_person || '',
    client_address: editData?.client_address || '',
    reference_id: editData?.reference_id || '',
    invoice_number: editData?.invoice_number || '',
    quotation_number: editData?.quotation_number || '',
    status: editData?.status || 'Active',
    plan_period: editData?.plan_period || 'yearly_plan',
    plan_duration: editData?.plan_duration || 1,
    expiry_reason: editData?.expiry_reason || '',
    product: editData?.product || '',
    description: editData?.description || '',
    quantity: editData?.quantity !== undefined ? editData.quantity : 1,
    purchase_cost: editData?.purchase_cost !== undefined ? editData.purchase_cost : '',
    total_purchase_cost: editData?.total_purchase_cost !== undefined ? editData.total_purchase_cost : '',
    sales_cost: editData?.sales_cost !== undefined ? editData.sales_cost : '',
    total_sales_cost: editData?.total_sales_cost !== undefined ? editData.total_sales_cost : '',
    profit: editData?.profit !== undefined ? editData.profit : '',
    vendor: editData?.vendor || '',
    entity: editData?.entity || '',
    reason: ''
  });

  const [selectedClientProfile, setSelectedClientProfile] = useState(null);

  const handleSelectClient = (client) => {
    setSelectedClientProfile(client);
    if (!client) return;

    if (client.is_manual) {
      setFormData(prev => ({ ...prev, client_name: client.client_name }));
      return;
    }

    setFormData(prev => ({
      ...prev,
      client_name: client.client_name || prev.client_name,
      client_email: client.client_email || prev.client_email,
      sales_email: client.sales_email || prev.sales_email,
      contact_number: client.contact_number || prev.contact_number,
      contact_person: client.contact_person || prev.contact_person,
      client_address: client.client_address || prev.client_address,
      owner: client.owner || prev.owner,
      plan_period: client.plan_period || prev.plan_period || 'yearly_plan',
      // Auto-suggest department and service category if not yet selected
      department_id: (!prev.department_id && client.department_id) ? String(client.department_id) : prev.department_id,
      category_id: (!prev.category_id && client.category_id) ? String(client.category_id) : prev.category_id,
      service: (!prev.service && client.service) ? client.service : prev.service,
    }));

    if (client.service && !selectedMainService) {
      setSelectedMainService(client.service);
    }

    toast.success(`Loaded details for ${client.client_name}`, {
      icon: '✨',
      duration: 3000,
    });
  };

  // Fetch departments list
  useEffect(() => {
    if (!token) { setDepartmentsLoading(false); return; }
    const controller = new AbortController();
    let isMounted = true;
    setDepartmentsLoading(true);
    fetch('/api/departments', {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (isMounted) setDepartments(data.filter(d => d.is_active));
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted && !controller.signal.aborted) setDepartmentsLoading(false);
      });
    return () => { isMounted = false; controller.abort(); };
  }, [token]);

  // Fetch services: either for specific department, or all department services for tenant
  useEffect(() => {
    if (!token) { setServicesLoading(false); return; }
    const controller = new AbortController();
    let isMounted = true;
    setServicesLoading(true);

    const url = formData.department_id 
      ? `/api/departments/${formData.department_id}/services`
      : '/api/services';

    fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (!isMounted) return;
        const activeServices = data.filter(s => s.is_active);
        setServices(activeServices);

        // Auto-match category_id or service name if already present
        if (formData.category_id) {
          const matched = activeServices.find(s => String(s.id) === String(formData.category_id));
          if (matched) {
            setSelectedMainService(matched.name);
            if (!formData.department_id && matched.department_id) {
              setFormData(prev => ({ ...prev, department_id: String(matched.department_id) }));
            }
          }
        } else if (formData.service) {
          const matched = activeServices.find(s => s.name.toLowerCase() === formData.service.toLowerCase());
          if (matched) {
            setFormData(prev => ({ 
              ...prev, 
              category_id: String(matched.id),
              department_id: prev.department_id || (matched.department_id ? String(matched.department_id) : prev.department_id)
            }));
            setSelectedMainService(matched.name);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted && !controller.signal.aborted) setServicesLoading(false);
      });
    return () => { isMounted = false; controller.abort(); };
  }, [formData.department_id, token, isUser, user]);

  // Users add the services they renew themselves (no pre-assigned service).
  const handleCreateService = async () => {
    const name = newServiceName.trim();
    if (!name || !formData.department_id) return;
    setCreatingService(true);
    try {
      const res = await fetch(`/api/departments/${formData.department_id}/services`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to add service.');
        return;
      }
      setServices(prev => [...prev, { ...data, is_active: true }]);
      setFormData(prev => ({ ...prev, category_id: String(data.id), service: data.name }));
      setSelectedMainService(data.name);
      setSelectedSubServices([]);
      setNewServiceName('');
      setAddingService(false);
      toast.success(`Service "${data.name}" added.`);
    } catch {
      toast.error('Failed to add service.');
    } finally {
      setCreatingService(false);
    }
  };

  const handleDepartmentChange = (e) => {
    const deptId = e.target.value;
    setFormData(prev => ({
      ...prev,
      department_id: deptId,
      category_id: '',
      service: ''
    }));
    setSelectedMainService('');
    setSelectedSubServices([]);
  };

  const handleServiceSelect = (e) => {
    const catId = e.target.value;
    const matched = services.find(s => String(s.id) === String(catId));
    if (matched) {
      setFormData(prev => ({
        ...prev,
        category_id: String(matched.id),
        service: matched.name,
        department_id: prev.department_id || (matched.department_id ? String(matched.department_id) : prev.department_id),
        owner: !prev.owner && matched.assigned_user_name ? matched.assigned_user_name : prev.owner,
        sales_email: !prev.sales_email && matched.assigned_user_email ? matched.assigned_user_email : prev.sales_email
      }));
      setSelectedMainService(matched.name);
      setSelectedSubServices([]);
    } else {
      setFormData(prev => ({
        ...prev,
        category_id: '',
        service: ''
      }));
      setSelectedMainService('');
      setSelectedSubServices([]);
    }
  };

  const currentDepartmentName = useMemo(() => {
    if (formData.department_id) {
      const d = departments.find(item => String(item.id) === String(formData.department_id));
      if (d) return d.name;
    }
    if (!isSuperAdmin && user?.departmentName) {
      return user.departmentName;
    }
    return '';
  }, [formData.department_id, departments, isSuperAdmin, user]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  useEffect(() => {
    const qty = parseInt(formData.quantity) || 0;
    const pCost = parseFloat(formData.purchase_cost) || 0;
    const sCost = parseFloat(formData.sales_cost) || 0;
    
    const totalP = qty * pCost;
    const totalS = qty * sCost;
    const prof = totalS - totalP;
    
    setFormData(prev => ({
      ...prev,
      total_purchase_cost: totalP,
      total_sales_cost: totalS,
      profit: prof
    }));
  }, [formData.quantity, formData.purchase_cost, formData.sales_cost]);

  useEffect(() => {
    const combined = selectedSubServices.length > 0
      ? `${selectedMainService} (${selectedSubServices.join(', ')})`
      : selectedMainService;
    setFormData(prev => ({ ...prev, service: combined }));
  }, [selectedMainService, selectedSubServices]);

  // Auto-fetch vendor-product specific sales cost when vendor and product are provided
  useEffect(() => {
    if (!formData.vendor || !formData.product || !token) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/pricing?search=${encodeURIComponent(formData.product)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const items = await res.json();
          const match = items.find(item => 
            item.vendor.toLowerCase().trim() === formData.vendor.toLowerCase().trim() &&
            item.product_name.toLowerCase().trim() === formData.product.toLowerCase().trim()
          );
          if (match) {
            setFormData(prev => ({
              ...prev,
              sales_cost: prev.sales_cost !== '' ? prev.sales_cost : (match.erp_price || match.sales_cost || ''),
              purchase_cost: prev.purchase_cost !== '' ? prev.purchase_cost : (match.sales_cost || '')
            }));
          }
        }
      } catch (err) {
        // ignore fetch errors
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [formData.vendor, formData.product, token]);

  const handleMainServiceChange = (e) => {
    const main = e.target.value;
    setSelectedMainService(main);
    setSelectedSubServices([]);
  };

  const handleSubServiceToggle = (sub) => {
    setSelectedSubServices(prev => {
      if (prev.includes(sub)) {
        return prev.filter(s => s !== sub);
      } else {
        return [...prev, sub];
      }
    });
  };

  const handleDateChange = (e) => {
    let val = e.target.value;
    val = val.replace(/[^0-9/]/g, '');
    const oldVal = formData.renewal_date || '';
    if (val.length > oldVal.length) {
      if (val.length === 2) val = val + '/';
      else if (val.length === 5) val = val + '/';
    }
    if (val.length <= 10) {
      setFormData({ ...formData, renewal_date: val });
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!acknowledged) {
      toast.error('Please acknowledge that the information is correct.');
      return;
    }
    setLoading(true);
    try {
      // Parse renewal_date from DD/MM/YYYY to YYYY-MM-DD
      let submissionData = { ...formData };
      if (submissionData.renewal_date) {
        const parts = submissionData.renewal_date.split('/');
        if (parts.length === 3) {
          const day = parts[0];
          const month = parts[1];
          const year = parts[2];
          const d = parseInt(day, 10);
          const m = parseInt(month, 10);
          const y = parseInt(year, 10);
          if (isNaN(d) || isNaN(m) || isNaN(y) || m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) {
            toast.error('Please enter a valid date in DD/MM/YYYY format.');
            setLoading(false);
            return;
          }
          submissionData.renewal_date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        } else {
          toast.error('Please enter the date in DD/MM/YYYY format.');
          setLoading(false);
          return;
        }
      }

      if (!submissionData.department_id) {
        toast.error('Please select a department.');
        setLoading(false);
        return;
      }
      if (!submissionData.category_id) {
        toast.error('Please select a service.');
        setLoading(false);
        return;
      }
      submissionData.department_id = parseInt(submissionData.department_id, 10);
      submissionData.category_id = parseInt(submissionData.category_id, 10);

      if (submissionData.plan_period) {
        const pp = String(submissionData.plan_period).trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (pp.includes('month')) submissionData.plan_period = 'monthly_plan';
        else if (pp.includes('quarter')) submissionData.plan_period = 'quarterly_plan';
        else if (pp.includes('half')) submissionData.plan_period = 'halfly_plan';
        else if (pp.includes('year')) submissionData.plan_period = 'yearly_plan';
        else submissionData.plan_period = 'yearly_plan';
      }

      const url = editData ? `/api/renewals/${editData.id}` : '/api/renewals';
      const method = editData ? 'PUT' : 'POST';
      
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(submissionData)
      });
      
      if (res.ok) {
        const saved = await res.json().catch(() => ({}));
        const savedId = editData?.id || saved?.id;
        if (domainValue && savedId) {
          try { await saveDomainDetails(token, savedId, domainValue); }
          catch (err) { toast.error(`Saved, but the extra details were not: ${err.message}`); }
        }
        toast.success(editData ? 'Record updated successfully.' : 'Renewal record created and locked.');
        onSuccess();
      } else {
        const error = await res.json();
        toast.error(error.error || 'Failed to save record');
      }
    } catch (err) {
      toast.error('Network error');
    } finally {
      setLoading(false);
    }
  };



  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 dark:bg-[#080611]/80 backdrop-blur-md animate-fade-in">
      <div className="modal-glass w-full max-w-2xl overflow-hidden rounded-2xl flex flex-col max-h-[90vh]">
        
        <div className="modal-header-glass px-6 py-4 flex justify-between items-center flex-shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {editData ? `Edit ${terms.renewal} Record` : `Add New ${terms.renewal}`}
            </h2>
            {(!editData && !isAdmin) && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-500" /> Record will be locked upon creation
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
          <form id="renewal-form" onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

              {/* Department selection: only ask if super_admin and no initialDepartmentId */}
              {isSuperAdmin && !initialDepartmentId ? (
                <div className="md:col-span-2">
                  <label className="label flex items-center justify-between">
                    <span>Department <span className="text-red-500">*</span></span>
                    {currentDepartmentName && (
                      <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400">
                        Selected: {currentDepartmentName}
                      </span>
                    )}
                  </label>
                  <GlassSelect 
                    required
                    value={formData.department_id ? String(formData.department_id) : ''}
                    placeholder="Select Department..."
                    options={departments.map(d => ({ value: String(d.id), label: d.name }))}
                    onChange={handleDepartmentChange}
                    className="w-full"
                  />
                  {departmentsLoading && (
                    <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-500" /> Loading departments...
                    </p>
                  )}
                </div>
              ) : (
                /* Department Badge: auto-assigned for dept_admin / user or when initialDepartmentId is provided */
                <div className="md:col-span-2 p-3 rounded-xl border border-brand-500/20 bg-brand-500/5 dark:bg-brand-950/20 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                    <div>
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Department</p>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        {currentDepartmentName || 'Assigned Department'}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-md bg-brand-500/10 text-brand-600 dark:text-brand-400">
                    Auto-assigned
                  </span>
                </div>
              )}

              <div className="md:col-span-2">
                <label className="label">Invoice Number <span className="text-red-500">*</span></label>
                <input 
                  type="text" 
                  name="invoice_number" 
                  required 
                  value={formData.invoice_number} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Enter invoice number..."
                />
              </div>

              <div className="md:col-span-2">
                <label className="label flex items-center justify-between">
                  <span>{terms.client} Name <span className="text-red-500">*</span></span>
                  <span className="text-[11px] font-normal text-slate-400">
                    Search existing to auto-fill or enter manually
                  </span>
                </label>
                <ClientAutocomplete
                  value={formData.client_name}
                  onChange={(val) => setFormData(prev => ({ ...prev, client_name: val }))}
                  onSelectClient={handleSelectClient}
                  selectedClient={selectedClientProfile}
                  onClearSelectedClient={() => setSelectedClientProfile(null)}
                  currentService={formData.service || selectedMainService}
                  required
                />
              </div>

              <div>
                <label className="label flex items-center justify-between">
                  <span>Service Name <span className="text-red-500">*</span></span>
                  {servicesLoading && (
                    <span className="text-[11px] font-normal text-slate-400 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin text-brand-500" /> Loading services...
                    </span>
                  )}
                </label>
                {services.length > 0 ? (
                  <GlassSelect 
                    required
                    value={formData.category_id ? String(formData.category_id) : ''} 
                    placeholder="Select Department Service..."
                    options={services.map(s => {
                      let label = s.name;
                      if (!formData.department_id && s.department_name) {
                        label += ` (${s.department_name})`;
                      }
                      if (s.group_name) {
                        label += ` • Group: ${s.group_name}`;
                      }
                      return { value: String(s.id), label };
                    })}
                    onChange={handleServiceSelect} 
                    className="w-full"
                  />
                ) : (
                  <div>
                    <GlassSelect 
                      disabled
                      value="" 
                      placeholder={
                        servicesLoading ? "Loading services..." : (formData.department_id ? "No services yet — add one below." : "Select a department first, then add a service.")
                      }
                      options={[]}
                      onChange={() => {}} 
                      className="w-full opacity-60 cursor-not-allowed"
                    />
                    {!servicesLoading && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                        Add the service you are renewing below to get started.
                      </p>
                    )}
                  </div>
                )}

                {formData.department_id && !editData && (
                  <div className="mt-2">
                    {!addingService ? (
                      <button
                        type="button"
                        onClick={() => setAddingService(true)}
                        className="text-[11px] font-semibold text-brand-600 hover:underline"
                      >
                        + Add a new service
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newServiceName}
                          onChange={e => setNewServiceName(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleCreateService(); } }}
                          className="input-field flex-1"
                          placeholder="e.g. Microsoft 365"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={handleCreateService}
                          disabled={creatingService || !newServiceName.trim()}
                          className="px-3 py-2 rounded-lg text-xs font-bold bg-brand-600 text-white disabled:opacity-50"
                        >
                          {creatingService ? 'Adding…' : 'Add'}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setAddingService(false); setNewServiceName(''); }}
                          className="px-2 py-2 text-xs text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {SUB_SERVICES[selectedMainService] && (
                  <div className="mt-2.5 p-3 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.04] space-y-2">
                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                      Select Sub-Services:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {SUB_SERVICES[selectedMainService].map(sub => (
                        <label 
                          key={sub} 
                          className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white"
                        >
                          <input 
                            type="checkbox" 
                            checked={selectedSubServices.includes(sub)}
                            onChange={() => handleSubServiceToggle(sub)}
                            className="rounded border-slate-300 dark:border-white/20 text-brand-600 focus:ring-brand-500/40 dark:bg-white/10"
                          />
                          <span>{sub}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="label">Quotation Number</label>
                <input 
                  type="text" 
                  name="quotation_number" 
                  value={formData.quotation_number} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Enter quotation number..."
                />
              </div>
              
              <div>
                <label className="label">Renewal Date {formData.status !== '-' && <span className="text-red-500">*</span>}</label>
                <GlassDatePicker 
                  name="renewal_date" 
                  placeholder="DD/MM/YYYY" 
                  required={formData.status !== '-'} 
                  value={formData.renewal_date} 
                  outputFormat="DD/MM/YYYY"
                  onChange={(e, val) => setFormData({ ...formData, renewal_date: val !== undefined ? val : e.target.value })} 
                  className="w-full" 
                />
              </div>
              <div>
                <label className="label">Contract Value (₹) {formData.status !== '-' && <span className="text-red-500">*</span>}</label>
                <input type="number" name="value" required={formData.status !== '-'} min="0" value={formData.value} onChange={handleChange} className="input-field" />
              </div>

              <div>
                <label className="label">Client Email <span className="text-red-500">*</span></label>
                <input type="email" name="client_email" required value={formData.client_email} onChange={handleChange} className="input-field" />
              </div>
              <div>
                <label className="label">Client secondary mail</label>
                <input 
                  type="email" 
                  name="sales_email" 
                  value={formData.sales_email} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Secondary email address"
                />
              </div>

              <div>
                <label className="label">Renewal owner <span className="text-red-500">*</span></label>
                <input type="text" name="owner" required value={formData.owner} onChange={handleChange} className="input-field" />
              </div>
              <div>
                <label className="label">Contact number <span className="text-red-500">*</span></label>
                <input type="text" name="contact_number" required value={formData.contact_number} onChange={handleChange} className="input-field" />
              </div>
              <div>
                <label className="label">Client contact person</label>
                <input type="text" name="contact_person" value={formData.contact_person} onChange={handleChange} className="input-field" placeholder="Who we speak to at the client" />
              </div>
              <div>
                <label className="label">Client address</label>
                <input type="text" name="client_address" value={formData.client_address} onChange={handleChange} className="input-field" placeholder="Office address" />
              </div>

              <div>
                <label className="label">Reference ID (invoice NO)</label>
                <input type="text" name="reference_id" value={formData.reference_id} onChange={handleChange} className="input-field" />
              </div>
              <div>
                <label className="label">Initial Status</label>
                <GlassSelect 
                  name="status" 
                  value={formData.status} 
                  onChange={handleChange} 
                  options={[
                    { value: 'Active', label: 'Active' },
                    { value: 'Pending Renewal', label: 'Pending Renewal' },
                    ...(formData.status === 'Expired' ? [{ value: 'Expired', label: 'Expired' }] : []),
                  ]}
                  className="w-full"
                />
              </div>
              <div>
                <label className="label">Plan Period</label>
                <GlassSelect 
                  name="plan_period" 
                  value={formData.plan_period} 
                  onChange={handleChange} 
                  options={[
                    { value: 'monthly_plan', label: 'Monthly plan' },
                    { value: 'quarterly_plan', label: 'Quarterly plan' },
                    { value: 'halfly_plan', label: 'Halfly plan' },
                    { value: 'yearly_plan', label: 'Yearly plan' },
                  ]}
                  className="w-full"
                />
              </div>
              {formData.plan_period === 'yearly_plan' && (
                <div>
                  <label className="label">Plan Duration (Years) <span className="text-red-500">*</span></label>
                  <input 
                    type="number" 
                    name="plan_duration" 
                    required 
                    min="1" 
                    value={formData.plan_duration} 
                    onChange={handleChange} 
                    className="input-field" 
                  />
                </div>
              )}

              <div className="md:col-span-2 border-t border-slate-200/80 dark:border-white/10 pt-5 mt-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Product & Financial Details
                </h3>
              </div>

              <div>
                <label className="label">Product</label>
                <input 
                  type="text" 
                  name="product" 
                  value={formData.product} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Enter product..."
                />
              </div>

              <div>
                <label className="label">Vendor</label>
                <input 
                  type="text" 
                  name="vendor" 
                  value={formData.vendor} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Enter vendor..."
                />
              </div>

              <div className="md:col-span-2">
                <label className="label">Description</label>
                <textarea 
                  name="description" 
                  rows="2"
                  value={formData.description} 
                  onChange={handleChange} 
                  className="input-field" 
                  placeholder="Enter description..."
                />
              </div>

              <div>
                <label className="label">Entity</label>
                <input
                  type="text"
                  name="entity"
                  value={formData.entity}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="Enter entity..."
                />
              </div>

              <div>
                <label className="label">Quantity</label>
                <input 
                  type="number" 
                  name="quantity" 
                  min="1"
                  value={formData.quantity} 
                  onChange={handleChange} 
                  className="input-field" 
                />
              </div>

              <div>
                <label className="label">Purchase Cost (₹)</label>
                <input 
                  type="number" 
                  name="purchase_cost" 
                  min="0"
                  step="any"
                  value={formData.purchase_cost} 
                  onChange={handleChange} 
                  className="input-field" 
                />
              </div>

              <div>
                <label className="label">Total Purchase Cost (₹)</label>
                <input 
                  type="number" 
                  name="total_purchase_cost" 
                  readOnly
                  disabled
                  value={formData.total_purchase_cost} 
                  className="input-field bg-black/[0.03] dark:bg-black/30 dark:border-white/5 text-slate-500 dark:text-slate-400 cursor-not-allowed" 
                />
              </div>

              <div>
                <label className="label">Sales Cost (₹)</label>
                <input 
                  type="number" 
                  name="sales_cost" 
                  min="0"
                  step="any"
                  value={formData.sales_cost} 
                  onChange={handleChange} 
                  className="input-field" 
                />
              </div>

              <div>
                <label className="label">Total Sales Cost (₹)</label>
                <input 
                  type="number" 
                  name="total_sales_cost" 
                  readOnly
                  disabled
                  value={formData.total_sales_cost} 
                  className="input-field bg-black/[0.03] dark:bg-black/30 dark:border-white/5 text-slate-500 dark:text-slate-400 cursor-not-allowed" 
                />
              </div>

              <div className="md:col-span-2">
                <label className="label">Profit (₹)</label>
                <input 
                  type="number" 
                  name="profit" 
                  readOnly
                  disabled
                  value={formData.profit} 
                  className={`input-field bg-black/[0.03] dark:bg-black/30 dark:border-white/5 cursor-not-allowed font-semibold ${formData.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`} 
                />
              </div>
            </div>

            {formData.status === 'Expired' && (
              <div>
                <label className="label">Expiry Reason <span className="text-rose-500">*</span></label>
                <textarea 
                  required
                  rows="2"
                  className="input-field"
                  placeholder="Describe why this renewal expired..."
                  name="expiry_reason"
                  value={formData.expiry_reason}
                  onChange={handleChange}
                ></textarea>
              </div>
            )}
            
            {editData && (
              <div>
                <label className="label">Reason for Update <span className="text-rose-500">*</span></label>
                <textarea 
                  required
                  rows="2"
                  className="input-field"
                  placeholder="Briefly describe why you are updating this record..."
                  value={formData.reason}
                  onChange={(e) => setFormData({...formData, reason: e.target.value})}
                ></textarea>
              </div>
            )}

            <div className="mt-4"><CustomDetails value={domainValue ?? dd.value} onChange={setDomainValue} /></div>
            {!isAdmin && (
              <div className="bg-brand-500/10 dark:bg-purple-950/25 border border-brand-500/20 dark:border-purple-500/30 p-4 rounded-xl mt-6">
                <h4 className="text-sm font-semibold text-brand-800 dark:text-purple-300 mb-1">Note</h4>
                <p className="text-xs text-brand-600 dark:text-purple-200/80">
                  Once saved, this data cannot be edited directly to ensure data integrity. The system will automatically calculate dates and schedule reminder emails based on the Renewal Date provided.
                </p>
              </div>
            )}
             <div className="flex items-center gap-2.5 mt-4">
              <input 
                type="checkbox" 
                id="acknowledgement" 
                required 
                className="w-4 h-4 rounded text-purple-600 dark:text-purple-500 border-slate-300 dark:border-white/20 focus:ring-purple-500/40 dark:bg-white/10 cursor-pointer"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
              />
              <label htmlFor="acknowledgement" className="text-xs text-slate-600 dark:text-slate-300 font-medium select-none cursor-pointer flex items-center">
                I acknowledge that the information provided above is correct and verified. <span className="text-rose-500 ml-1">*</span>
              </label>
            </div>
          </form>
        </div>

        <div className="modal-footer-glass px-6 py-4 flex justify-end gap-3 flex-shrink-0">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" form="renewal-form" disabled={loading} className="btn-primary flex items-center gap-2">
            {loading ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div> : (editData ? <Edit3 className="w-4 h-4" /> : <Save className="w-4 h-4" />)}
            {editData ? 'Save Changes' : 'Save & Lock Record'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
