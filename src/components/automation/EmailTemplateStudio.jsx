import React, { useState, useEffect, useMemo, useRef } from 'react';
import { confirmDialog } from '../ConfirmHost';
import AppSelect from '../AppSelect';
import toast from 'react-hot-toast';
import { 
  FileCode, Sparkles, Send, RefreshCw, Eye, Smartphone, Monitor, 
  RotateCcw, Plus, Trash2, CheckCircle2, AlertCircle, Search, 
  Layers, X, Edit3, Mail, Image as ImageIcon, Type, 
  AlignLeft, AlignCenter, AlignRight, Users, Check, ChevronDown, 
  ChevronUp, Bold, Italic, Underline, Palette, Sliders, Info, Copy, Clock,
  Upload, UploadCloud, HardDrive, Link2
} from 'lucide-react';


const ACCENT_COLORS = [
  { label: 'Emerald Green', value: '#10b981' },
  { label: 'Ocean Blue', value: '#0284c7' },
  { label: 'Brand Indigo', value: '#6366f1' },
  { label: 'Royal Violet', value: '#7c3aed' },
  { label: 'Amber Alert', value: '#d97706' },
  { label: 'Critical Rose', value: '#dc2626' },
  { label: 'Deep Slate', value: '#334155' },
];

const FONT_FAMILIES = [
  { key: 'sans', label: 'Modern Sans-Serif (Standard)', font: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" },
  { key: 'serif', label: 'Classic Serif (Formal)', font: "Georgia, Cambria, 'Times New Roman', serif" },
  { key: 'outfit', label: 'Outfit (Geometric Clean)', font: "'Outfit', -apple-system, sans-serif" },
  { key: 'mono', label: 'Technical Monospace', font: "'SF Mono', Consolas, monospace" },
];

const FONT_SIZES = [
  { key: '13px', label: 'Small (13px)' },
  { key: '14px', label: 'Normal (14px)' },
  { key: '16px', label: 'Large (16px)' },
  { key: '18px', label: 'Huge (18px)' },
];

const LOGO_SIZES = [
  { key: 'small', label: 'Small (32px)', height: '32px' },
  { key: 'medium', label: 'Medium (46px)', height: '46px' },
  { key: 'large', label: 'Large (60px)', height: '60px' },
  { key: 'banner', label: 'Banner (75px)', height: '75px' },
];

export default function EmailTemplateStudio({ token, user }) {
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState([]);
  const [variables, setVariables] = useState([]);
  const [sampleData, setSampleData] = useState({});
  const [departments, setDepartments] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Live Editor State
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [editorSubject, setEditorSubject] = useState('');
  const [editorLetterContent, setEditorLetterContent] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoSize, setLogoSize] = useState('medium');
  const [logoPosition, setLogoPosition] = useState('left');
  const [showLogo, setShowLogo] = useState(false);
  const [logoSourceMode, setLogoSourceMode] = useState('upload'); // 'upload' | 'url'
  const [logoFileName, setLogoFileName] = useState('');
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);
  const logoFileInputRef = useRef(null);

  // Normalize / convert Google Drive links to direct image URL
  const normalizeLogoUrl = (url) => {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    const fileIdMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (fileIdMatch && fileIdMatch[1] && (trimmed.includes('drive.google.com') || trimmed.includes('docs.google.com'))) {
      return `https://lh3.googleusercontent.com/d/${fileIdMatch[1]}`;
    }
    return trimmed;
  };

  // Process uploaded image file from local device or drive
  const processLogoFile = (file) => {
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload a valid image file (PNG, JPG, SVG, WebP, GIF).');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('Logo image must be under 5MB.');
      return;
    }

    // SVGs: keep clean vector format directly
    if (file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = (e) => {
        setLogoUrl(e.target.result);
        setLogoFileName(`${file.name} (${Math.round(file.size / 1024)} KB)`);
        setLogoSourceMode('upload');
        setShowLogo(true);
        toast.success(`SVG Logo "${file.name}" loaded successfully.`);
      };
      reader.readAsDataURL(file);
      return;
    }

    // Raster images: optimize on canvas
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 600;
        const maxH = 240;
        let width = img.width;
        let height = img.height;

        const ratio = Math.min(maxW / width, maxH / height, 1);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const compressedDataUrl = canvas.toDataURL(mimeType, 0.92);
        setLogoUrl(compressedDataUrl);
        setLogoFileName(`${file.name} (${Math.round(file.size / 1024)} KB)`);
        setLogoSourceMode('upload');
        setShowLogo(true);
        toast.success(`Logo "${file.name}" uploaded from device.`);
      };
      img.onerror = () => {
        toast.error('Failed to parse image file.');
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  const handleLogoFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      processLogoFile(file);
    }
    e.target.value = '';
  };

  const handleLogoDrop = (e) => {
    e.preventDefault();
    setIsDraggingLogo(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processLogoFile(file);
    }
  };
  const [fontFamily, setFontFamily] = useState('sans');
  const [fontSize, setFontSize] = useState('14px');
  const [textAlign, setTextAlign] = useState('left');
  const [accentColor, setAccentColor] = useState('#10b981');
  const [ccDepartmentIds, setCcDepartmentIds] = useState([]);
  const [ccCustomEmails, setCcCustomEmails] = useState([]);
  const [customCcInput, setCustomCcInput] = useState('');
  const [showCcSection, setShowCcSection] = useState(false);
  const [showDesignBar, setShowDesignBar] = useState(true);
  const [viewportMode, setViewportMode] = useState('desktop'); // 'desktop' | 'mobile'
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [testSendRecipient, setTestSendRecipient] = useState(user?.email || '');
  const [sendingTest, setSendingTest] = useState(false);

  // Raw HTML view toggle (for advanced users only, default is FALSE)
  const [showRawHtml, setShowRawHtml] = useState(false);
  const [rawHtmlContent, setRawHtmlContent] = useState('');

  // Create Custom Template Modal & Filter State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [activeTabFilter, setActiveTabFilter] = useState('all'); // 'all' | 'standard' | 'internal' | 'custom'
  const [createForm, setCreateForm] = useState({
    name: '',
    template_key: 'custom_renewal_notice',
    keyManuallyEdited: false,
    category: 'client_outbound',
    stage: 'Custom / On-Demand',
    subject: 'Renewal Notice: Update regarding {{serviceName}} contract',
    letter_content: '',
    accent_color: '#6366f1',
  });

  const letterTextareaRef = useRef(null);

  const [timelineMilestones, setTimelineMilestones] = useState([]);

  // Fetch initial data
  const fetchData = async () => {
    try {
      setLoading(true);
      const [tplRes, varRes, deptRes, timeRes] = await Promise.all([
        fetch('/api/automation/templates', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/automation/templates/variables', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/automation/cc-departments', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/automation/timelines', { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      if (tplRes.ok) {
        const data = await tplRes.json();
        setTemplates(data.templates || []);
      }
      if (varRes.ok) {
        const data = await varRes.json();
        setVariables(data.variables || []);
        setSampleData(data.sampleData || {});
      }
      if (deptRes.ok) {
        const data = await deptRes.json();
        setDepartments(data.departments || []);
      }
      if (timeRes.ok) {
        const timeData = await timeRes.json();
        const tenantTimeline = (timeData.timelines || []).find((t) => t.scope_type === 'tenant') || timeData.timelines?.[0];
        setTimelineMilestones(tenantTimeline?.steps || timeData.default_steps || []);
      }
    } catch (err) {
      console.error('Failed to load email studio data:', err);
      toast.error('Failed to load email studio');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) fetchData();

    const handleTimelineUpdated = () => {
      fetchData();
    };
    window.addEventListener('timeline-updated', handleTimelineUpdated);
    return () => window.removeEventListener('timeline-updated', handleTimelineUpdated);
  }, [token]);

  // Counts for filter pills
  const standardCount = useMemo(() => templates.filter(t => t.is_standard_renewal).length, [templates]);
  const internalCount = useMemo(() => templates.filter(t => t.category === 'internal_alert').length, [templates]);
  const customCount = useMemo(() => templates.filter(t => t.is_custom).length, [templates]);

  // Filter templates list
  const filteredTemplates = useMemo(() => {
    return templates.filter(t => {
      if (activeTabFilter === 'standard' && !t.is_standard_renewal) return false;
      if (activeTabFilter === 'internal' && t.category !== 'internal_alert') return false;
      if (activeTabFilter === 'custom' && !t.is_custom) return false;

      const matchesCategory = categoryFilter === 'all' || t.category === categoryFilter;
      const matchesSearch = !searchQuery || 
        t.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.subject?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.template_key?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.stage?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.description?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [templates, activeTabFilter, categoryFilter, searchQuery]);

  // Open Editor for Template
  const handleOpenEditor = (template) => {
    setEditingTemplate(template);
    setEditorSubject(template.subject || '');
    setEditorLetterContent(template.letter_content || '');
    const currentLogo = template.logo_url || '';
    setLogoUrl(currentLogo);
    setLogoSize(template.logo_size || 'medium');
    setLogoPosition(template.logo_position || 'left');
    setShowLogo(Boolean(template.logo_url));
    if (currentLogo.startsWith('data:')) {
      setLogoSourceMode('upload');
      setLogoFileName('Custom uploaded logo');
    } else {
      setLogoSourceMode(currentLogo ? 'url' : 'upload');
      setLogoFileName(currentLogo === '/Marslab_RLogo_Alpha_BG.svg' ? 'Marslab_RLogo_Alpha_BG.svg' : '');
    }
    setFontFamily(template.font_family || 'sans');
    setFontSize(template.font_size || '14px');
    setTextAlign(template.text_align || 'left');
    setAccentColor(template.accent_color || '#10b981');
    setCcDepartmentIds(Array.isArray(template.cc_department_ids) ? template.cc_department_ids : []);
    setCcCustomEmails(Array.isArray(template.cc_custom_emails) ? template.cc_custom_emails : []);
    setRawHtmlContent(template.body_html || '');
    setShowRawHtml(false);
    setTestSendRecipient(user?.email || '');
    setShowCcSection(Boolean(template.cc_department_ids?.length || template.cc_custom_emails?.length));
  };

  // Close Editor
  const handleCloseEditor = () => {
    setEditingTemplate(null);
    setEditorSubject('');
    setEditorLetterContent('');
    setLogoUrl('');
    setLogoFileName('');
    setShowRawHtml(false);
  };

  // Insert Variable Token at Cursor Position
  const handleInsertVariable = (varKey) => {
    const tokenStr = `{{${varKey}}}`;
    if (!letterTextareaRef.current) {
      setEditorLetterContent(prev => prev + ' ' + tokenStr);
      return;
    }
    const textarea = letterTextareaRef.current;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentVal = editorLetterContent;
    const newVal = currentVal.substring(0, start) + tokenStr + currentVal.substring(end);
    setEditorLetterContent(newVal);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + tokenStr.length, start + tokenStr.length);
    }, 50);
  };

  // Toggle Department for CC
  const handleToggleDepartmentCc = (deptId) => {
    setCcDepartmentIds(prev => {
      if (prev.includes(deptId)) {
        return prev.filter(id => id !== deptId);
      } else {
        return [...prev, deptId];
      }
    });
  };

  // Add Custom CC email
  const handleAddCustomCc = (e) => {
    e?.preventDefault();
    const email = customCcInput.trim().toLowerCase();
    if (!email) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Please enter a valid email address');
      return;
    }
    if (ccCustomEmails.includes(email)) {
      toast.error('Email is already in CC list');
      return;
    }
    setCcCustomEmails(prev => [...prev, email]);
    setCustomCcInput('');
  };

  const handleRemoveCustomCc = (email) => {
    setCcCustomEmails(prev => prev.filter(e => e !== email));
  };

  // Compute resolved CC user emails from selected departments
  const resolvedCcInfo = useMemo(() => {
    const selectedDepts = departments.filter(d => ccDepartmentIds.includes(d.id));
    const deptEmails = [];
    const deptDescriptions = [];

    selectedDepts.forEach(d => {
      if (d.emails?.length > 0) {
        deptEmails.push(...d.emails);
        deptDescriptions.push(`${d.name} (${d.emails.length} users: ${d.emails.join(', ')})`);
      } else {
        deptDescriptions.push(`${d.name} (0 members currently)`);
      }
    });

    const allEmails = [...new Set([...deptEmails, ...ccCustomEmails])];
    return {
      allEmails,
      deptDescriptions,
      count: allEmails.length,
      displayString: allEmails.join(', ')
    };
  }, [departments, ccDepartmentIds, ccCustomEmails]);

  // Construct Responsive HTML Preview
  const livePreviewHtml = useMemo(() => {
    const interpolate = (str) => {
      if (!str) return '';
      return str.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
        if (sampleData[key] !== undefined && sampleData[key] !== null) return String(sampleData[key]);
        const camel = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
        if (sampleData[camel] !== undefined && sampleData[camel] !== null) return String(sampleData[camel]);
        return match;
      });
    };

    if (showRawHtml && rawHtmlContent) {
      return interpolate(rawHtmlContent);
    }

    const fontFamilies = {
      sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
      serif: "Georgia, Cambria, 'Times New Roman', Times, serif",
      mono: "'SF Mono', Consolas, 'Liberation Mono', Menlo, Courier, monospace",
      outfit: "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    };
    const selectedFont = fontFamilies[fontFamily] || fontFamilies.sans;

    const logoHeights = {
      small: '32px',
      medium: '46px',
      large: '60px',
      banner: '75px',
    };
    const logoH = logoHeights[logoSize] || '46px';
    const logoAlignStyle = logoPosition === 'center' ? 'text-align: center;' : logoPosition === 'right' ? 'text-align: right;' : 'text-align: left;';

    // Format paragraphs from letter text
    const paragraphs = (editorLetterContent || '')
      .split('\n\n')
      .map(p => `<p style="margin: 0 0 16px 0; line-height: 1.65;">${p.replace(/\n/g, '<br/>')}</p>`)
      .join('');

    const logoBlock = showLogo && logoUrl
      ? `<div style="padding: 24px 32px 16px 32px; ${logoAlignStyle} background: #ffffff;">
          <img src="${logoUrl}" alt="Company Logo" style="height: ${logoH}; max-width: 240px; object-fit: contain; display: inline-block;" />
        </div>`
      : '';

    const renderedSubject = interpolate(editorSubject);
    const category = editingTemplate?.category || 'client_outbound';

    const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { margin:0; padding: 20px 12px; background: #f8fafc; font-family: ${selectedFont}; -webkit-font-smoothing: antialiased; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(0,0,0,0.04); }
    .header { background: linear-gradient(135deg, ${accentColor} 0%, ${accentColor}dd 100%); padding: 28px 32px; color: #ffffff; }
    .badge { background: rgba(255,255,255,0.22); padding: 4px 10px; border-radius: 100px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; display: inline-block; margin-bottom: 8px; }
    .title { margin: 0 0 6px 0; font-size: 22px; font-weight: 800; line-height: 1.25; color: #ffffff; }
    .body { padding: 32px; color: #1e293b; font-size: ${fontSize || '14px'}; line-height: 1.65; text-align: ${textAlign || 'left'}; }
    .summary-box { background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid ${accentColor}; border-radius: 10px; padding: 16px 20px; margin: 24px 0; text-align: left; }
    .summary-title { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px; margin-bottom: 10px; }
    .summary-row { display: flex; justify-content: space-between; margin-bottom: 6px; font-size: 13px; }
    .btn-wrap { text-align: center; margin: 28px 0 20px 0; }
    .btn { background: ${accentColor}; color: #ffffff !important; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-weight: 700; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px ${accentColor}40; }
    .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 32px; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    ${logoBlock}
    <div class="header">
      ${category === 'client_outbound' ? `<span class="badge">Renewal Notice</span>` : ''}
      <h1 class="title">${editingTemplate?.name || 'Service Notification'}</h1>
      <p style="margin:0;font-size:13px;color:rgba(255,255,255,0.92);">${renderedSubject}</p>
    </div>
    <div class="body">
      ${paragraphs}
      ${category === 'client_outbound' ? `
      <div class="summary-box">
        <div class="summary-title">Renewal Summary</div>
        <div class="summary-row"><strong>Service:</strong> <span>{{serviceName}}</span></div>
        <div class="summary-row"><strong>Expiry Date:</strong> <span>{{renewalDate}}</span></div>
        <div class="summary-row"><strong>Days Remaining:</strong> <span>{{daysRemaining}} days</span></div>
        <div class="summary-row"><strong>Renewal Value:</strong> <span style="font-weight:700;color:${accentColor};">{{amount}}</span></div>
      </div>
      <div class="btn-wrap">
        <a href="{{paymentLink}}" class="btn">Proceed with Renewal</a>
      </div>` : ''}
    </div>
    <div class="footer">
      <p style="margin:0 0 4px 0;">This email was sent by <strong>{{companyName}}</strong> via Renewal Management System.</p>
      <p style="margin:0;font-size:11px;color:#94a3b8;">If you believe this was sent in error, please contact {{assignedEmail}}.</p>
    </div>
  </div>
</body>
</html>`;

    return interpolate(fullHtml);
  }, [
    editorSubject, editorLetterContent, logoUrl, logoSize, logoPosition, showLogo,
    fontFamily, fontSize, textAlign, accentColor, sampleData, editingTemplate,
    showRawHtml, rawHtmlContent
  ]);

  // Save Template
  const handleSaveTemplate = async () => {
    if (!editingTemplate) return;
    if (!editorSubject.trim()) {
      toast.error('Subject line cannot be empty.');
      return;
    }
    if (!editorLetterContent.trim() && !rawHtmlContent.trim()) {
      toast.error('Email content cannot be empty.');
      return;
    }

    setSavingTemplate(true);
    try {
      const payload = {
        template_key: editingTemplate.template_key,
        name: editingTemplate.name,
        category: editingTemplate.category,
        description: editingTemplate.description,
        subject: editorSubject.trim(),
        letter_content: editorLetterContent,
        logo_url: showLogo ? logoUrl.trim() : null,
        logo_size: logoSize,
        logo_position: logoPosition,
        font_family: fontFamily,
        font_size: fontSize,
        text_align: textAlign,
        accent_color: accentColor,
        cc_department_ids: ccDepartmentIds,
        cc_custom_emails: ccCustomEmails,
        variables: editingTemplate.variables || [],
        is_custom: editingTemplate.is_custom || false,
      };

      const res = await fetch('/api/automation/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        toast.success(`Template "${editingTemplate.name}" saved & published successfully!`);
        fetchData();
        setEditingTemplate(prev => ({
          ...prev,
          ...payload,
          is_customized: true
        }));
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to save template');
      }
    } catch (err) {
      toast.error('Network error saving template');
    } finally {
      setSavingTemplate(false);
    }
  };

  // Reset Template to System Default
  const handleResetTemplate = async (templateKey) => {
    if (!(await confirmDialog({ title: 'Reset template?', message: 'Reset this template to system defaults? Any custom styling, logo, and CC settings will be restored.', confirmText: 'Reset', tone: 'danger' }))) {
      return;
    }

    try {
      const res = await fetch(`/api/automation/templates/${templateKey}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Template reset to system default.');
        await fetchData();
        if (editingTemplate?.template_key === templateKey) {
          handleCloseEditor();
        }
      } else {
        toast.error('Failed to reset template');
      }
    } catch (err) {
      toast.error('Error resetting template');
    }
  };

  // Open Create Custom Template Modal
  const openCreateModal = () => {
    setCreateForm({
      name: '',
      template_key: 'custom_renewal_notice',
      keyManuallyEdited: false,
      category: 'client_outbound',
      stage: 'Custom / On-Demand',
      subject: 'Renewal Notice: Update regarding {{serviceName}} contract',
      letter_content: `Dear {{clientName}},

We are writing regarding your subscription for {{serviceName}} ({{productName}}), which is due for renewal on {{renewalDate}}.

Summary:
• Service: {{serviceName}}
• Current Expiry: {{renewalDate}}
• Renewal Value: {{amount}}

Please review the contract details and let us know if you wish to confirm or adjust your subscription.

Access your portal:
{{paymentLink}}

Warm regards,
{{companyName}}`,
      accent_color: '#6366f1',
      isDuplicate: false,
      sourceTemplateName: '',
      logo_url: '',
      logo_size: 'medium',
      logo_position: 'left',
      font_family: 'sans',
      font_size: '14px',
      text_align: 'left',
      cc_department_ids: [],
      cc_custom_emails: [],
    });
    setIsCreateModalOpen(true);
  };

  // Open Duplicate / Clone Template Modal
  const openDuplicateModal = (tpl) => {
    const rawKey = (tpl.template_key || 'template').replace(/^custom_/, '');
    const randomSuffix = Math.floor(100 + Math.random() * 900);
    const cleanKey = `custom_${rawKey}_copy_${randomSuffix}`;

    setCreateForm({
      name: `${tpl.name} (Copy)`,
      template_key: cleanKey,
      keyManuallyEdited: true,
      category: tpl.category || 'client_outbound',
      stage: tpl.stage ? `${tpl.stage} (Copy)` : 'Custom / On-Demand',
      subject: tpl.subject || 'Renewal Notice: Update regarding {{serviceName}} contract',
      letter_content: tpl.letter_content || '',
      accent_color: tpl.accent_color || '#6366f1',
      isDuplicate: true,
      sourceTemplateName: tpl.name,
      logo_url: tpl.logo_url || '',
      logo_size: tpl.logo_size || 'medium',
      logo_position: tpl.logo_position || 'left',
      font_family: tpl.font_family || 'sans',
      font_size: tpl.font_size || '14px',
      text_align: tpl.text_align || 'left',
      cc_department_ids: tpl.cc_department_ids || [],
      cc_custom_emails: tpl.cc_custom_emails || [],
    });
    setIsCreateModalOpen(true);
  };

  // Submit Create Custom Template (or Duplicate)
  const handleCreateCustomTemplate = async (e) => {
    e?.preventDefault();
    if (!createForm.name?.trim() || !createForm.subject?.trim() || !createForm.template_key?.trim()) {
      toast.error('Please enter Template Name, Identifier Key, and Subject.');
      return;
    }

    setCreatingTemplate(true);
    try {
      const cleanKey = createForm.template_key.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const res = await fetch('/api/automation/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          template_key: cleanKey,
          name: createForm.name.trim(),
          category: createForm.category,
          stage: createForm.stage,
          subject: createForm.subject.trim(),
          letter_content: createForm.letter_content,
          accent_color: createForm.accent_color,
          logo_url: createForm.logo_url ? createForm.logo_url.trim() : null,
          logo_size: createForm.logo_size || 'medium',
          logo_position: createForm.logo_position || 'left',
          font_family: createForm.font_family || 'sans',
          font_size: createForm.font_size || '14px',
          text_align: createForm.text_align || 'left',
          cc_department_ids: createForm.cc_department_ids || [],
          cc_custom_emails: createForm.cc_custom_emails || [],
          is_custom: true,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create template');

      toast.success(
        createForm.isDuplicate
          ? `Template "${createForm.sourceTemplateName}" duplicated as "${createForm.name}"!`
          : `Custom template "${createForm.name}" created successfully!`
      );
      setIsCreateModalOpen(false);
      await fetchData();

      if (data.template) {
        handleOpenEditor(data.template);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to create template');
    } finally {
      setCreatingTemplate(false);
    }
  };

  // Delete Custom Template Permanently
  const handleDeleteCustomTemplate = async (templateKey, templateName) => {
    if (!(await confirmDialog({
      title: 'Delete Custom Email Template?',
      message: `Are you sure you want to permanently delete "${templateName}"? This action cannot be undone.`,
      confirmText: 'Delete Template',
      tone: 'danger'
    }))) {
      return;
    }

    try {
      const res = await fetch(`/api/automation/templates/${templateKey}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Custom template deleted.');
        await fetchData();
        if (editingTemplate?.template_key === templateKey) {
          handleCloseEditor();
        }
      } else {
        toast.error(data.error || 'Failed to delete template');
      }
    } catch (err) {
      toast.error('Error deleting custom template');
    }
  };

  // Test Send Current Live Template
  const handleTestSend = async () => {
    if (!testSendRecipient) {
      toast.error('Please enter a recipient email for testing.');
      return;
    }

    setSendingTest(true);
    try {
      const res = await fetch(`/api/automation/templates/${editingTemplate.template_key}/test-send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          to: testSendRecipient,
          subject: editorSubject,
          letter_content: editorLetterContent,
          logo_url: showLogo ? logoUrl.trim() : null,
          logo_size: logoSize,
          logo_position: logoPosition,
          font_family: fontFamily,
          font_size: fontSize,
          text_align: textAlign,
          accent_color: accentColor,
          cc_department_ids: ccDepartmentIds,
          cc_custom_emails: ccCustomEmails,
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(`Test email dispatched to ${testSendRecipient}${data.cc ? ` (CC: ${data.cc})` : ''}!`);
      } else {
        toast.error(data.error || 'Failed to dispatch test email');
      }
    } catch (err) {
      toast.error('Error sending test email');
    } finally {
      setSendingTest(false);
    }
  };


  if (loading) {
    return (
      <div className="p-12 text-center text-surface-400">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-brand-500" />
        <span className="text-xs">Loading email studio & templates...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-white via-purple-50/60 to-indigo-50/40 dark:from-purple-950/40 dark:via-surface-900/80 dark:to-surface-900/60 p-6 rounded-3xl border border-purple-200/90 dark:border-purple-500/30 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-2 rounded-xl bg-purple-50 text-purple-600 border border-purple-200 dark:bg-purple-500/20 dark:text-purple-400 dark:border-purple-500/30 shadow-2xs">
              <Mail className="w-5 h-5" />
            </span>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Email Templates Studio
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-400 dark:border-emerald-500/30 shadow-2xs">
              Mandatory 5 Standard + Custom
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-surface-400 max-w-2xl leading-relaxed">
            Manage mandatory 5-stage standard client renewal email templates, internal department alerts, and create custom email templates with visual typography styling, dynamic variables, and custom branding.
          </p>
        </div>

        {user?.role === 'super_admin' && (
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-md shadow-purple-600/30 transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create Custom Template</span>
          </button>
        )}
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Category & Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTabFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTabFilter === 'all'
                ? 'bg-purple-600 text-white shadow-sm shadow-purple-600/30'
                : 'bg-white dark:bg-stone-900/60 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:border-purple-300'
            }`}
          >
            <span>All Templates</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeTabFilter === 'all' ? 'bg-purple-800 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
            }`}>
              {templates.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTabFilter('standard')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTabFilter === 'standard'
                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                : 'bg-white dark:bg-stone-900/60 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:border-emerald-300'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Timeline Reminders</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeTabFilter === 'standard' ? 'bg-emerald-800 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
            }`}>
              {standardCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTabFilter('internal')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTabFilter === 'internal'
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                : 'bg-white dark:bg-stone-900/60 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:border-blue-300'
            }`}
          >
            <span>Internal Notice</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeTabFilter === 'internal' ? 'bg-blue-800 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
            }`}>
              {internalCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTabFilter('custom')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              activeTabFilter === 'custom'
                ? 'bg-purple-600 text-white shadow-sm shadow-purple-600/30'
                : 'bg-white dark:bg-stone-900/60 text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:border-purple-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Custom Templates</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeTabFilter === 'custom' ? 'bg-purple-800 text-white' : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
            }`}>
              {customCount}
            </span>
          </button>
        </div>

        {/* Search */}
        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-surface-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search templates, stages or subjects..."
            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs border border-surface-200 dark:border-surface-700 bg-white dark:bg-stone-900 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
          />
        </div>
      </div>

      {/* Timeline Sync Status Banner */}
      <div className="p-4 rounded-2xl bg-gradient-to-r from-purple-500/10 via-indigo-500/10 to-brand-500/10 border border-purple-200/80 dark:border-purple-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-purple-600/30">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold text-surface-900 dark:text-white flex items-center gap-2 flex-wrap">
              <span>Renewal Timeline Synchronized</span>
              <span className="px-2 py-0.2 rounded-full text-[10px] font-extrabold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                {standardCount} Timeline Milestone Templates
              </span>
            </div>
            <p className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
              Default reminder templates dynamically represent each milestone in your active Renewal Timeline ({timelineMilestones.map(s => Number(s.days_before) === 0 ? '0d (Due Date)' : `${s.days_before}d`).join(', ') || '30d, 15d, 7d, 3d, 0d'}).
            </p>
          </div>
        </div>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredTemplates.map(tpl => (
          <div
            key={tpl.template_key}
            className="p-5 rounded-3xl bg-white dark:bg-stone-900/70 border border-surface-200/80 dark:border-surface-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                {/* Stage / Standard Pill */}
                {tpl.is_standard_renewal ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    <span>
                      {tpl.days_before !== undefined
                        ? (Number(tpl.days_before) === 0 ? 'Timeline · Due Date (0d)' : `Timeline · ${tpl.days_before}d Reminder`)
                        : `Timeline · ${tpl.stage || 'Renewal'}`}
                    </span>
                  </span>
                ) : tpl.template_key === 'renewal_stage_overdue' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 text-amber-500" />
                    <span>Post-Expiry · Grace Period</span>
                  </span>
                ) : tpl.is_custom ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/30 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    <span>Custom · {tpl.stage || 'On-Demand'}</span>
                  </span>
                ) : tpl.category === 'internal_alert' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 flex items-center gap-1">
                    <Users className="w-3 h-3 text-blue-500" />
                    <span>Internal Notice Window</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300 border border-slate-300 dark:border-zinc-700">
                    Client Outbound Base
                  </span>
                )}

                <div className="flex items-center gap-1">
                  {tpl.is_custom ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                      User Created
                    </span>
                  ) : tpl.is_customized ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      Live Custom
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium text-surface-400">
                      System Default
                    </span>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-surface-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors">
                  {tpl.name}
                </h3>
                <p className="text-xs text-surface-500 dark:text-surface-400 line-clamp-2 mt-1">
                  {tpl.description || 'Outbound notification template.'}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-surface-50 dark:bg-stone-800/40 border border-surface-200/40 dark:border-surface-700/40">
                <span className="text-[10px] text-surface-400 block font-semibold uppercase tracking-wider mb-0.5">Subject</span>
                <p className="text-xs text-surface-700 dark:text-surface-300 font-medium truncate">
                  {tpl.subject}
                </p>
              </div>

              {/* CC indicator tag */}
              {tpl.cc_department_ids?.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold bg-indigo-50 dark:bg-indigo-950/30 px-2 py-1 rounded-lg">
                  <Users className="w-3 h-3" />
                  <span>CC: {tpl.cc_department_ids.length} Department Group(s)</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-4 mt-4 border-t border-surface-200/50 dark:border-surface-700/30">
              <span className="text-[10px] font-mono text-surface-400 truncate max-w-[130px]" title={tpl.template_key}>
                {tpl.template_key}
              </span>

              <div className="flex items-center gap-1.5">
                {/* Delete button for custom templates */}
                {tpl.is_custom && user?.role === 'super_admin' && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomTemplate(tpl.template_key, tpl.name)}
                    title="Delete custom template permanently"
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer border border-transparent hover:border-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Reset to system default for customized default templates */}
                {!tpl.is_custom && tpl.is_customized && user?.role === 'super_admin' && (
                  <button
                    type="button"
                    onClick={() => handleResetTemplate(tpl.template_key)}
                    title="Reset to system default"
                    className="p-1.5 rounded-lg text-surface-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Duplicate Template Button */}
                <button
                  type="button"
                  onClick={() => openDuplicateModal(tpl)}
                  title={`Duplicate "${tpl.name}" as a new custom template`}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-purple-50 dark:bg-zinc-800 dark:hover:bg-purple-950/40 text-slate-700 dark:text-zinc-300 hover:text-purple-600 dark:hover:text-purple-300 border border-slate-200 dark:border-zinc-700 hover:border-purple-300 transition-all cursor-pointer shadow-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenEditor(tpl)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-purple-500/10 hover:bg-purple-500 text-purple-600 hover:text-white dark:text-purple-400 dark:hover:text-white transition-all shadow-sm cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Visual Editor
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {filteredTemplates.length === 0 && (
        <div className="p-12 text-center rounded-3xl bg-white dark:bg-stone-900 border border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
          <Mail className="w-8 h-8 mx-auto mb-2 opacity-40 text-purple-500" />
          <p className="text-sm font-bold text-slate-800 dark:text-white">No email templates match this filter</p>
          <p className="text-xs text-slate-500 mt-1">Try switching tabs or resetting your search query.</p>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────
          CREATE CUSTOM EMAIL TEMPLATE MODAL
      ────────────────────────────────────────────────────────────────────────── */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-2xl bg-white dark:bg-stone-900 rounded-3xl shadow-2xl border border-surface-200 dark:border-surface-800 overflow-hidden flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-surface-200 dark:border-surface-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className={`p-2 rounded-xl border ${
                  createForm.isDuplicate 
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30' 
                    : 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30'
                }`}>
                  {createForm.isDuplicate ? <Copy className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {createForm.isDuplicate ? `Duplicate Template: ${createForm.sourceTemplateName}` : 'Create Custom Email Template'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {createForm.isDuplicate
                      ? 'Cloning content, tokens, typography, and styling into a new independent template'
                      : 'Define a new customized template with dynamic variables and branding'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleCreateCustomTemplate} className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
              {createForm.isDuplicate && (
                <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center gap-2.5 text-xs text-indigo-700 dark:text-indigo-300">
                  <Copy className="w-4 h-4 shrink-0 text-indigo-500" />
                  <span>
                    Cloning from <strong>{createForm.sourceTemplateName}</strong>. All visual styling, typography, variables, and CC routings have been copied.
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Template Display Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. VIP Client Renewal Notice"
                    value={createForm.name}
                    onChange={(e) => {
                      const nameVal = e.target.value;
                      const slug = 'custom_' + nameVal.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
                      setCreateForm(prev => ({
                        ...prev,
                        name: nameVal,
                        template_key: prev.keyManuallyEdited ? prev.template_key : (slug || 'custom_template')
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-zinc-800 bg-white dark:bg-stone-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Unique Template Key *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="custom_vip_client_renewal"
                    value={createForm.template_key}
                    onChange={(e) => setCreateForm({ ...createForm, template_key: e.target.value, keyManuallyEdited: true })}
                    className="w-full px-3 py-2 rounded-xl font-mono border border-slate-300 dark:border-zinc-800 bg-slate-50 dark:bg-stone-950 text-purple-700 dark:text-purple-300 focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Category
                  </label>
                  <AppSelect
                    value={createForm.category}
                    onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-zinc-800 bg-white dark:bg-stone-950 text-slate-900 dark:text-white"
                  >
                    <option value="client_outbound">Client Outbound (Client Reminders & Notices)</option>
                    <option value="internal_alert">Internal Team Alert (Department Heads & Staff)</option>
                  </AppSelect>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1">
                    Stage / Timing Description
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 60 Days Before / Quarterly Audit"
                    value={createForm.stage}
                    onChange={(e) => setCreateForm({ ...createForm, stage: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-zinc-800 bg-white dark:bg-stone-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                  />
                </div>
              </div>

              {/* Accent Color */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Brand Accent Color
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {ACCENT_COLORS.map(c => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setCreateForm({ ...createForm, accent_color: c.value })}
                      title={c.label}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                        createForm.accent_color === c.value ? 'scale-110 border-slate-900 dark:border-white shadow-md' : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.value }}
                    />
                  ))}
                </div>
              </div>

              {/* Subject */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Subject Line *
                  </label>
                  <span className="text-[11px] text-slate-400">Tokens supported e.g. {`{{serviceName}}`}</span>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Renewal Notice: {{serviceName}} due on {{renewalDate}}"
                  value={createForm.subject}
                  onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-zinc-800 bg-white dark:bg-stone-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/30"
                />
              </div>

              {/* Letter Content */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Initial Letter Body
                  </label>
                  <span className="text-[11px] text-slate-400">Can be refined later in Visual Editor</span>
                </div>
                <textarea
                  rows={6}
                  value={createForm.letter_content}
                  onChange={(e) => setCreateForm({ ...createForm, letter_content: e.target.value })}
                  className="w-full p-3 rounded-2xl border border-slate-300 dark:border-zinc-800 bg-white dark:bg-stone-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-purple-500/30 leading-relaxed"
                />
              </div>

              {/* Variable Chips */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-stone-950/60 border border-slate-200 dark:border-zinc-800">
                <span className="text-[11px] font-bold text-slate-600 dark:text-zinc-400 uppercase tracking-wider block mb-1.5">
                  Available Dynamic Placeholders (Click to Append):
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                  {variables.map(v => (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => setCreateForm(prev => ({
                        ...prev,
                        letter_content: prev.letter_content + ' ' + `{{${v.key}}}`
                      }))}
                      className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-purple-500/10 hover:bg-purple-500 hover:text-white text-purple-700 dark:text-purple-300 border border-purple-500/20 transition cursor-pointer"
                    >
                      {`{{${v.key}}}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingTemplate}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-md shadow-purple-600/30 transition cursor-pointer disabled:opacity-60"
                >
                  {creatingTemplate ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>{createForm.isDuplicate ? 'Duplicating Template...' : 'Creating Template...'}</span>
                    </>
                  ) : (
                    <>
                      {createForm.isDuplicate ? <Copy className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                      <span>{createForm.isDuplicate ? 'Duplicate & Open Visual Editor' : 'Create & Open Visual Editor'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────────────
          SPLIT-SCREEN LIVE GMAIL-STYLE TEMPLATE STUDIO MODAL
      ────────────────────────────────────────────────────────────────────────── */}
      {editingTemplate && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-[96vw] xl:max-w-7xl h-[92vh] bg-surface-50 dark:bg-stone-900 rounded-3xl shadow-2xl border border-surface-200/80 dark:border-surface-800 overflow-hidden flex flex-col">
            
            {/* Modal Header */}
            <div className="px-6 py-4 bg-white dark:bg-stone-900 border-b border-surface-200 dark:border-surface-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="p-2 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30">
                  <Mail className="w-5 h-5" />
                </span>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-surface-900 dark:text-white">
                      {editingTemplate.name}
                    </h3>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-surface-100 dark:bg-stone-800 text-surface-500">
                      {editingTemplate.template_key}
                    </span>
                    {editingTemplate.days_before !== undefined && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-emerald-500" />
                        {Number(editingTemplate.days_before) === 0 ? 'Fires on Expiration Due Date' : `Fires ${editingTemplate.days_before} Days Before Expiry`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-surface-500 dark:text-surface-400">
                    Google Mail Style Visual Letter Editor & Real-time Live Preview
                  </p>
                </div>
              </div>

              {/* Viewport switcher & Close */}
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 bg-surface-100 dark:bg-surface-800 p-1 rounded-xl border border-surface-200/60 dark:border-surface-700/60">
                  <button
                    onClick={() => setViewportMode('desktop')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      viewportMode === 'desktop'
                        ? 'bg-white dark:bg-stone-900 text-purple-600 dark:text-purple-400 shadow-sm'
                        : 'text-surface-500 hover:text-surface-900 dark:hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    Desktop
                  </button>
                  <button
                    onClick={() => setViewportMode('mobile')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                      viewportMode === 'mobile'
                        ? 'bg-white dark:bg-stone-900 text-purple-600 dark:text-purple-400 shadow-sm'
                        : 'text-surface-500 hover:text-surface-900 dark:hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Mobile
                  </button>
                </div>

                <button
                  onClick={handleCloseEditor}
                  className="p-2 rounded-xl text-surface-400 hover:text-surface-700 dark:hover:text-white hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Split Screen Body */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              
              {/* LEFT PANE: GMAIL-STYLE VISUAL COMPOSE & CUSTOMIZER (7 Cols) */}
              <div className="lg:col-span-7 border-r border-surface-200 dark:border-surface-800 flex flex-col overflow-y-auto p-5 space-y-4 bg-white dark:bg-stone-950">
                
                {/* 1. Recipient & CC Routing Header (Gmail Style) */}
                <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-stone-900/60 border border-surface-200/80 dark:border-surface-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-surface-500 font-medium">To:</span>
                    <span className="text-surface-700 dark:text-surface-300 font-semibold truncate">
                      Client Contact Email (e.g. Acme Global Corp &lt;billing@client.com&gt;)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCcSection(prev => !prev)}
                      className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1"
                    >
                      <Users className="w-3.5 h-3.5" />
                      {showCcSection ? 'Hide CC' : '+ Add Department CC'}
                      {resolvedCcInfo.count > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-500 text-white font-bold">
                          {resolvedCcInfo.count}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Collapsible CC Selection Section */}
                  {showCcSection && (
                    <div className="pt-2 border-t border-surface-200 dark:border-surface-700/60 space-y-2.5 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-surface-600 dark:text-surface-300 uppercase tracking-wider flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-purple-500" />
                          Department Group CC Recipients
                        </span>
                        <span className="text-[11px] text-surface-400">
                          Select department to CC all members
                        </span>
                      </div>

                      {/* Departments checkboxes */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {departments.length === 0 ? (
                          <p className="text-xs text-surface-400 col-span-2">No departments found.</p>
                        ) : (
                          departments.map(dept => {
                            const isSelected = ccDepartmentIds.includes(dept.id);
                            return (
                              <label
                                key={dept.id}
                                className={`flex items-start gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition-all ${
                                  isSelected
                                    ? 'bg-purple-500/10 border-purple-500 text-purple-900 dark:text-purple-200'
                                    : 'bg-white dark:bg-stone-800 border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-300 hover:border-purple-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleDepartmentCc(dept.id)}
                                  className="mt-0.5 rounded text-purple-600 focus:ring-purple-500"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="font-semibold truncate">{dept.name}</div>
                                  <div className="text-[10px] text-surface-400 truncate">
                                    {dept.memberCount || 0} user(s): {dept.emails?.join(', ') || 'No users'}
                                  </div>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>

                      {/* Custom CC input */}
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="email"
                          value={customCcInput}
                          onChange={(e) => setCustomCcInput(e.target.value)}
                          placeholder="Add individual custom CC email (e.g. supervisor@company.com)..."
                          className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-stone-800 text-surface-900 dark:text-white"
                          onKeyDown={(e) => { if (e.key === 'Enter') handleAddCustomCc(e); }}
                        />
                        <button
                          type="button"
                          onClick={handleAddCustomCc}
                          className="px-3 py-1.5 text-xs rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold transition-colors"
                        >
                          Add CC
                        </button>
                      </div>

                      {/* Custom CC chips */}
                      {ccCustomEmails.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ccCustomEmails.map(em => (
                            <span
                              key={em}
                              className="px-2 py-0.5 rounded-lg text-xs bg-surface-200 dark:bg-surface-700 text-surface-800 dark:text-surface-200 flex items-center gap-1.5"
                            >
                              {em}
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomCc(em)}
                                className="hover:text-rose-500"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Email Subject Line */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-bold text-surface-700 dark:text-surface-300">
                      Email Subject Line
                    </label>
                    <span className="text-[11px] text-surface-400">Supports variable tags</span>
                  </div>
                  <input
                    type="text"
                    value={editorSubject}
                    onChange={(e) => setEditorSubject(e.target.value)}
                    placeholder="e.g. Renewal Reminder: Your {{serviceName}} expires in 30 days"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-stone-900 text-surface-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                  />
                </div>

                {/* 3. Logo & Letter Styling Customizer Bar */}
                <div className="p-3.5 rounded-2xl bg-surface-50 dark:bg-stone-900/40 border border-surface-200/80 dark:border-surface-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-surface-700 dark:text-surface-300 flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-purple-500" />
                      Logo & Letter Placement Controls
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDesignBar(prev => !prev)}
                      className="text-xs text-purple-600 dark:text-purple-400 font-semibold hover:underline flex items-center gap-1"
                    >
                      {showDesignBar ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      {showDesignBar ? 'Collapse' : 'Expand'}
                    </button>
                  </div>

                  {showDesignBar && (
                    <div className="space-y-3 pt-2 border-t border-surface-200/60 dark:border-surface-700/50 animate-fade-in text-xs">
                      
                      {/* Logo Section */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 cursor-pointer font-semibold text-surface-700 dark:text-surface-300">
                            <input
                              type="checkbox"
                              checked={showLogo}
                              onChange={(e) => setShowLogo(e.target.checked)}
                              className="rounded text-purple-600 focus:ring-purple-500"
                            />
                            Include Company Logo in Email
                          </label>

                          {showLogo && (
                            <button
                              type="button"
                              onClick={() => {
                                setLogoUrl('/Marslab_RLogo_Alpha_BG.svg');
                                setLogoFileName('Marslab_RLogo_Alpha_BG.svg');
                                setLogoSourceMode('url');
                                toast.success('Default MarsLab Logo applied.');
                              }}
                              className="text-[11px] text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1 font-medium"
                            >
                              <Sparkles className="w-3 h-3" />
                              Use Default MarsLab Logo
                            </button>
                          )}
                        </div>

                        {showLogo && (
                          <div className="p-3.5 rounded-xl bg-white dark:bg-stone-900 border border-surface-200 dark:border-surface-800 space-y-3">
                            
                            {/* Source Mode Switcher Tabs */}
                            <div className="flex items-center gap-1.5 p-1 rounded-lg bg-surface-100 dark:bg-stone-800/80 border border-surface-200/70 dark:border-surface-700/60 w-fit">
                              <button
                                type="button"
                                onClick={() => setLogoSourceMode('upload')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                                  logoSourceMode === 'upload'
                                    ? 'bg-white dark:bg-stone-900 text-purple-600 dark:text-purple-400 shadow-sm'
                                    : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
                                }`}
                              >
                                <HardDrive className="w-3.5 h-3.5" />
                                Upload from Device / Drive
                              </button>
                              <button
                                type="button"
                                onClick={() => setLogoSourceMode('url')}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                                  logoSourceMode === 'url'
                                    ? 'bg-white dark:bg-stone-900 text-purple-600 dark:text-purple-400 shadow-sm'
                                    : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200'
                                }`}
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                Image URL / Drive Link
                              </button>
                            </div>

                            {/* Upload from Local Device or Local Drive */}
                            {logoSourceMode === 'upload' && (
                              <div className="space-y-2">
                                <input
                                  type="file"
                                  ref={logoFileInputRef}
                                  onChange={handleLogoFileChange}
                                  accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml,image/gif"
                                  className="hidden"
                                />

                                <div
                                  onDragOver={(e) => { e.preventDefault(); setIsDraggingLogo(true); }}
                                  onDragLeave={() => setIsDraggingLogo(false)}
                                  onDrop={handleLogoDrop}
                                  onClick={() => logoFileInputRef.current?.click()}
                                  className={`relative border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
                                    isDraggingLogo
                                      ? 'border-purple-500 bg-purple-500/10'
                                      : 'border-surface-300 dark:border-surface-700 hover:border-purple-400 bg-surface-50/50 dark:bg-stone-800/40'
                                  }`}
                                >
                                  <div className="flex flex-col items-center justify-center gap-1.5">
                                    <div className="w-8 h-8 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                                      <UploadCloud className="w-4 h-4" />
                                    </div>
                                    <div className="text-xs font-semibold text-surface-800 dark:text-surface-200">
                                      Click to upload logo from device or local drive
                                    </div>
                                    <p className="text-[10px] text-surface-400 dark:text-surface-500">
                                      PNG, JPG, SVG, WebP, GIF (max 5MB) • Drag & drop supported
                                    </p>
                                    <div className="mt-1">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-stone-800 border border-surface-200 dark:border-surface-700 text-purple-600 dark:text-purple-400 shadow-sm">
                                        <HardDrive className="w-3 h-3" /> Browse Files
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Image URL / Google Drive Sharing Link */}
                            {logoSourceMode === 'url' && (
                              <div className="space-y-1.5">
                                <label className="block text-[10px] uppercase font-bold text-surface-400">
                                  Logo Image URL or Google Drive Link
                                </label>
                                <input
                                  type="text"
                                  value={logoUrl}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const normalized = normalizeLogoUrl(val);
                                    setLogoUrl(normalized);
                                    if (normalized !== val) {
                                      toast.success('Google Drive link converted to direct image URL.');
                                      setLogoFileName('Google Drive Image');
                                    }
                                  }}
                                  placeholder="https://example.com/logo.png or Google Drive share link"
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-surface-200 dark:border-surface-700 text-xs bg-surface-50 dark:bg-stone-800 text-surface-900 dark:text-surface-100"
                                />
                                {logoUrl.includes('googleusercontent.com') && (
                                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Google Drive link converted for direct email viewing.
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Current Active Logo Preview & Details Bar */}
                            {logoUrl && (
                              <div className="flex items-center justify-between p-2.5 rounded-lg bg-surface-100/70 dark:bg-stone-800/80 border border-surface-200/80 dark:border-surface-700/70">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-14 h-9 rounded-md border border-surface-200 dark:border-surface-700 bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[size:10px_10px] bg-[position:0_0,0_5px,5px_-5px,-5px_0] dark:bg-none dark:bg-stone-900 flex items-center justify-center p-1 overflow-hidden shrink-0">
                                    <img
                                      src={logoUrl}
                                      alt="Logo Preview"
                                      className="max-h-full max-w-full object-contain"
                                      onError={(e) => {
                                        e.target.style.display = 'none';
                                      }}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-surface-800 dark:text-surface-200 truncate">
                                      {logoFileName || (logoUrl.startsWith('data:') ? 'Uploaded Device Image' : logoUrl.split('/').pop() || 'Company Logo')}
                                    </div>
                                    <div className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                                      <CheckCircle2 className="w-3 h-3" />
                                      Active in Email Template
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (logoSourceMode === 'upload') {
                                        logoFileInputRef.current?.click();
                                      } else {
                                        setLogoUrl('');
                                        setLogoFileName('');
                                      }
                                    }}
                                    className="px-2 py-1 rounded text-[10px] font-semibold text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-950/40"
                                  >
                                    {logoSourceMode === 'upload' ? 'Replace' : 'Clear'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLogoUrl('');
                                      setLogoFileName('');
                                    }}
                                    className="p-1 rounded text-surface-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                    title="Remove Logo"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Logo Placement & Logo Size Controls */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-surface-200/60 dark:border-surface-700/50">
                              {/* Logo Position */}
                              <div>
                                <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                                  Logo Placement
                                </label>
                                <div className="flex items-center rounded-lg border border-surface-200 dark:border-surface-700 p-0.5 bg-surface-100 dark:bg-stone-800">
                                  <button
                                    type="button"
                                    onClick={() => setLogoPosition('left')}
                                    className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 ${
                                      logoPosition === 'left' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                                    }`}
                                  >
                                    <AlignLeft className="w-3 h-3" /> Left
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setLogoPosition('center')}
                                    className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 ${
                                      logoPosition === 'center' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                                    }`}
                                  >
                                    <AlignCenter className="w-3 h-3" /> Center
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setLogoPosition('right')}
                                    className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 ${
                                      logoPosition === 'right' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                                    }`}
                                  >
                                    <AlignRight className="w-3 h-3" /> Right
                                  </button>
                                </div>
                              </div>

                              {/* Logo Size */}
                              <div className="sm:col-span-2">
                                <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                                  Logo Size
                                </label>
                                <div className="grid grid-cols-4 gap-1 rounded-lg border border-surface-200 dark:border-surface-700 p-0.5 bg-surface-100 dark:bg-stone-800">
                                  {LOGO_SIZES.map(s => (
                                    <button
                                      key={s.key}
                                      type="button"
                                      onClick={() => setLogoSize(s.key)}
                                      className={`py-1 rounded-md text-[10px] font-semibold text-center ${
                                        logoSize === s.key ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                                      }`}
                                    >
                                      {s.label.split(' ')[0]}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                          </div>
                        )}
                      </div>

                      {/* Letter & Typography Controls */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-surface-200/50 dark:border-surface-700/40">
                        {/* Font Family */}
                        <div>
                          <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                            Font Family
                          </label>
                          <AppSelect
                            value={fontFamily}
                            onChange={(e) => setFontFamily(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-surface-200 dark:border-surface-700 text-xs bg-white dark:bg-stone-900 text-surface-900 dark:text-white"
                          >
                            {FONT_FAMILIES.map(f => (
                              <option key={f.key} value={f.key}>{f.label}</option>
                            ))}
                          </AppSelect>
                        </div>

                        {/* Font Size */}
                        <div>
                          <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                            Letter Font Size
                          </label>
                          <AppSelect
                            value={fontSize}
                            onChange={(e) => setFontSize(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-surface-200 dark:border-surface-700 text-xs bg-white dark:bg-stone-900 text-surface-900 dark:text-white"
                          >
                            {FONT_SIZES.map(s => (
                              <option key={s.key} value={s.key}>{s.label}</option>
                            ))}
                          </AppSelect>
                        </div>

                        {/* Text Alignment */}
                        <div>
                          <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                            Text Alignment
                          </label>
                          <div className="flex items-center rounded-lg border border-surface-200 dark:border-surface-700 p-0.5 bg-surface-100 dark:bg-stone-800">
                            <button
                              type="button"
                              onClick={() => setTextAlign('left')}
                              className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center ${
                                textAlign === 'left' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                              }`}
                            >
                              <AlignLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setTextAlign('center')}
                              className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center ${
                                textAlign === 'center' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                              }`}
                            >
                              <AlignCenter className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setTextAlign('right')}
                              className={`flex-1 py-1 rounded-md text-[11px] font-semibold flex items-center justify-center ${
                                textAlign === 'right' ? 'bg-white dark:bg-stone-900 text-purple-600 shadow-sm' : 'text-surface-500'
                              }`}
                            >
                              <AlignRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Accent Color */}
                        <div>
                          <label className="block text-[10px] uppercase font-bold text-surface-400 mb-1">
                            Accent Color
                          </label>
                          <div className="flex items-center gap-1.5 pt-1">
                            {ACCENT_COLORS.map(c => (
                              <button
                                key={c.value}
                                type="button"
                                onClick={() => setAccentColor(c.value)}
                                title={c.label}
                                className={`w-5 h-5 rounded-full border-2 transition-transform ${
                                  accentColor === c.value ? 'scale-125 border-surface-900 dark:border-white' : 'border-transparent hover:scale-110'
                                }`}
                                style={{ backgroundColor: c.value }}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Dynamic Variables Palette (Preserved & Enhanced) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-surface-700 dark:text-surface-300 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                      Dynamic Variables Palette
                    </span>
                    <span className="text-[11px] text-surface-400">Click to insert at cursor</span>
                  </div>

                  <div className="flex flex-wrap gap-1.5 p-2 rounded-xl bg-surface-50 dark:bg-stone-900/60 border border-surface-200/60 dark:border-surface-800 max-h-24 overflow-y-auto">
                    {variables.map(v => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => handleInsertVariable(v.key)}
                        title={`${v.label} (e.g. ${v.sample})`}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-medium bg-purple-500/10 hover:bg-purple-500 hover:text-white text-purple-700 dark:text-purple-300 border border-purple-500/20 transition-colors shadow-2xs"
                      >
                        {`{{${v.key}}}`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 5. Google Mail Visual Compose Canvas */}
                <div className="flex-1 flex flex-col space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-bold text-surface-700 dark:text-surface-300 flex items-center gap-1.5">
                      <Edit3 className="w-3.5 h-3.5 text-purple-500" />
                      Email Letter Body (Gmail Style Visual Compose)
                    </label>

                    {/* Advanced toggle for power users */}
                    <button
                      type="button"
                      onClick={() => setShowRawHtml(prev => !prev)}
                      className="text-[11px] text-surface-400 hover:text-purple-600 dark:hover:text-purple-400"
                    >
                      {showRawHtml ? 'Switch to Visual Compose' : 'Advanced HTML Mode'}
                    </button>
                  </div>

                  {showRawHtml ? (
                    <textarea
                      value={rawHtmlContent}
                      onChange={(e) => setRawHtmlContent(e.target.value)}
                      placeholder="Paste or edit full HTML..."
                      rows={14}
                      className="w-full flex-1 min-h-[280px] p-3 rounded-2xl font-mono text-xs border border-surface-200 dark:border-surface-700 bg-stone-900 text-emerald-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                    />
                  ) : (
                    <div className="flex-1 flex flex-col rounded-2xl border border-surface-200 dark:border-surface-700 overflow-hidden shadow-xs">
                      {/* Gmail-Style Quick Preset Bar */}
                      <div className="px-3 py-1.5 bg-surface-100 dark:bg-stone-800 border-b border-surface-200 dark:border-surface-700 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleInsertVariable('clientName')}
                            className="px-2 py-0.5 rounded text-[11px] bg-white dark:bg-stone-900 text-surface-700 dark:text-surface-300 hover:text-purple-600 font-semibold"
                          >
                            + Dear {`{{clientName}}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInsertVariable('serviceName')}
                            className="px-2 py-0.5 rounded text-[11px] bg-white dark:bg-stone-900 text-surface-700 dark:text-surface-300 hover:text-purple-600 font-semibold"
                          >
                            + Service Name
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInsertVariable('renewalDate')}
                            className="px-2 py-0.5 rounded text-[11px] bg-white dark:bg-stone-900 text-surface-700 dark:text-surface-300 hover:text-purple-600 font-semibold"
                          >
                            + Expiry Date
                          </button>
                        </div>

                        <span className="text-[10px] text-surface-400 font-medium">
                          Font: {fontSize} · {textAlign}
                        </span>
                      </div>

                      {/* Main visual letter textarea */}
                      <textarea
                        ref={letterTextareaRef}
                        value={editorLetterContent}
                        onChange={(e) => setEditorLetterContent(e.target.value)}
                        placeholder="Write your email letter here naturally, just like Google Mail..."
                        rows={14}
                        style={{
                          fontSize: fontSize,
                          textAlign: textAlign,
                        }}
                        className="w-full flex-1 min-h-[300px] p-4 text-surface-900 dark:text-white bg-white dark:bg-stone-900 focus:outline-none resize-none leading-relaxed"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* RIGHT PANE: LIVE SANDBOX PREVIEW (5 Cols) */}
              <div className="lg:col-span-5 bg-surface-100/70 dark:bg-stone-900/60 flex flex-col overflow-hidden">
                
                {/* Live Preview Header Info Bar */}
                <div className="p-3 bg-white/80 dark:bg-stone-900/80 border-b border-surface-200 dark:border-surface-800 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-bold text-surface-400 tracking-wider">
                      Live Recipient View
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold">
                      ● Active Sandbox
                    </span>
                  </div>

                  <div className="font-mono text-[11px] text-surface-600 dark:text-surface-300 truncate">
                    <strong>To:</strong> Acme Global Corp &lt;billing@client.com&gt;
                  </div>

                  {resolvedCcInfo.count > 0 && (
                    <div className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 truncate bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded">
                      <strong>Cc:</strong> {resolvedCcInfo.displayString}
                    </div>
                  )}

                  <div className="text-[11px] text-surface-800 dark:text-surface-200 font-bold truncate">
                    <strong>Subject:</strong> {livePreviewHtml ? editorSubject.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => sampleData[k] || `[${k}]`) : editorSubject}
                  </div>
                </div>

                {/* Sandboxed Iframe Preview */}
                <div className="flex-1 p-4 overflow-y-auto flex justify-center items-start">
                  <div 
                    className={`bg-white rounded-2xl shadow-xl overflow-hidden border border-surface-200 transition-all ${
                      viewportMode === 'mobile' ? 'w-[375px]' : 'w-full max-w-[620px]'
                    }`}
                  >
                    <iframe
                      srcDoc={livePreviewHtml}
                      title="Email Live Preview"
                      sandbox="allow-same-origin"
                      className="w-full min-h-[560px] border-0"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Bottom Footer Actions */}
            <div className="px-6 py-4 bg-white dark:bg-stone-900 border-t border-surface-200 dark:border-surface-800 flex flex-col sm:flex-row items-center justify-between gap-3">
              
              {/* Test send input & button */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="email"
                  value={testSendRecipient}
                  onChange={(e) => setTestSendRecipient(e.target.value)}
                  placeholder="Test recipient email..."
                  className="px-3 py-2 rounded-xl text-xs border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-stone-800 text-surface-900 dark:text-white min-w-[240px]"
                />
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={handleTestSend}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-800 dark:text-surface-200 transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingTest ? 'Sending...' : 'Send Live Test'}
                </button>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end flex-wrap">
                <button
                  type="button"
                  onClick={handleCloseEditor}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const currentTpl = {
                      ...editingTemplate,
                      subject: editorSubject,
                      letter_content: editorLetterContent,
                      logo_url: showLogo ? logoUrl.trim() : null,
                      logo_size: logoSize,
                      logo_position: logoPosition,
                      font_family: fontFamily,
                      font_size: fontSize,
                      text_align: textAlign,
                      accent_color: accentColor,
                      cc_department_ids: ccDepartmentIds,
                      cc_custom_emails: ccCustomEmails,
                    };
                    handleCloseEditor();
                    openDuplicateModal(currentTpl);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-200 transition-colors cursor-pointer"
                  title="Clone this design into a new custom template"
                >
                  <Copy className="w-3.5 h-3.5 text-purple-500" />
                  <span>Duplicate as New</span>
                </button>
                <button
                  type="button"
                  disabled={savingTemplate}
                  onClick={handleSaveTemplate}
                  className="flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-lg shadow-purple-500/20 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {savingTemplate ? 'Saving & Publishing...' : 'Save & Publish Template'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
